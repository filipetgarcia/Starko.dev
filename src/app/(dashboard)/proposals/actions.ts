"use server"

import { revalidatePath } from "next/cache"
import { redirect } from "next/navigation"

import type { FormState } from "@/components/action-form"
import { logActivity } from "@/lib/activity"
import { addDays, todayIso } from "@/lib/format"
import { isoDate, str } from "@/lib/form-values"
import { parseMoney } from "@/lib/money"
import { addDefaultClauses } from "@/lib/clauses"
import { draftIntro, loadProposal, totals } from "@/lib/proposals"
import { createAdminClient } from "@/lib/supabase/admin"
import { getRates } from "@/lib/valuation"
import { getActionWorkspace } from "@/lib/workspace"

async function ctx() {
  const w = await getActionWorkspace()
  return { org: w.organisation!.id, who: w.displayName, club: w.organisation!.name }
}

function refresh(id?: string, dealId?: string) {
  revalidatePath("/proposals")
  if (id) revalidatePath(`/proposals/${id}`)
  if (dealId) revalidatePath(`/pipeline/${dealId}`)
  revalidatePath("/pipeline")
}

async function own(org: string, proposalId: string) {
  const { data } = await createAdminClient().from("proposals").select("id, deal_id, status, title").eq("id", proposalId).eq("organisation_id", org).maybeSingle()
  return data
}

async function introFor(org: string, club: string, who: string, proposalId: string) {
  const loaded = await loadProposal({ org, id: proposalId })
  if (!loaded) return null
  const { deal, company, lines } = loaded
  const { data: news } = await createAdminClient()
    .from("intel_items")
    .select("title")
    .eq("organisation_id", org)
    .eq(deal?.partner_id ? "partner_id" : "prospect_id", (deal?.partner_id ?? deal?.prospect_id)!)
    .neq("signal", "risk")
    .neq("status", "dismissed")
    .order("published_at", { ascending: false })
    .limit(3)
  return draftIntro({
    club,
    company: company?.name ?? "your company",
    contactName: company?.contact_name ?? null,
    sector: company?.sector ?? null,
    isPartner: !!deal?.partner_id,
    lines: lines.map((l) => `${l.quantity} × ${l.description}${l.times > 1 ? ` ${l.unit_label ?? `× ${l.times}`}` : ""}`),
    news: (news ?? []).map((n) => n.title),
    from: who,
  })
}

export async function createProposal(dealId: string) {
  const { org, who } = await ctx()
  const supabase = createAdminClient()
  const { data: deal } = await supabase.from("deals").select("id, title, partner_id, prospect_id").eq("id", dealId).eq("organisation_id", org).maybeSingle()
  if (!deal) return
  const { data, error } = await supabase
    .from("proposals")
    .insert({ organisation_id: org, deal_id: deal.id, title: deal.title, valid_until: addDays(todayIso(), 30), created_by: who })
    .select("id")
    .single()
  if (error || !data) return
  await supabase.from("deal_activities").insert({ organisation_id: org, deal_id: deal.id, kind: "system", body: "Proposal started", created_by: who })
  refresh(data.id, deal.id)
  redirect(`/proposals/${data.id}`)
}

export async function updateProposal(proposalId: string, _prev: FormState, fd: FormData): Promise<FormState> {
  const { org } = await ctx()
  const p = await own(org, proposalId)
  if (!p) return { ok: false, message: "That proposal no longer exists." }
  const title = str(fd, "title", 160)
  if (!title) return { ok: false, message: "Give the proposal a title." }
  const years = Math.round(Number(str(fd, "years", 2) || "1"))
  const discount = Number(str(fd, "discount_pct", 6).replace("%", "") || "0")
  if (!Number.isFinite(years) || years < 1 || years > 10) return { ok: false, message: "Years should be between 1 and 10." }
  if (!Number.isFinite(discount) || discount < 0 || discount > 100) return { ok: false, message: "The discount should be a percentage from 0 to 100." }
  await createAdminClient()
    .from("proposals")
    .update({ title, intro: str(fd, "intro", 4000) || null, years, discount_pct: discount, valid_until: isoDate(fd, "valid_until"), updated_at: new Date().toISOString() })
    .eq("id", proposalId)
  refresh(proposalId, p.deal_id)
  return { ok: true, message: "Saved." }
}

export async function redraftIntro(proposalId: string) {
  const { org, who, club } = await ctx()
  const p = await own(org, proposalId)
  if (!p) return
  const intro = await introFor(org, club, who, proposalId)
  if (intro) await createAdminClient().from("proposals").update({ intro, updated_at: new Date().toISOString() }).eq("id", proposalId)
  refresh(proposalId)
}

export async function addLine(proposalId: string, _prev: FormState, fd: FormData): Promise<FormState> {
  const { org } = await ctx()
  const p = await own(org, proposalId)
  if (!p) return { ok: false, message: "That proposal no longer exists." }
  const supabase = createAdminClient()
  const itemId = str(fd, "inventory_item_id", 40) || null
  let description = str(fd, "description", 200)
  let placement: string | null = null
  let price = parseMoney(str(fd, "unit_price", 30))
  if (itemId) {
    const { data: item } = await supabase.from("inventory_items").select("id, name, placement, rate").eq("id", itemId).eq("organisation_id", org).maybeSingle()
    if (!item) return { ok: false, message: "Choose inventory from the list." }
    description ||= item.name
    placement = item.placement
    if (price === null) price = item.rate != null ? Number(item.rate) : ((await getRates(org)).get(`placement:${item.placement ?? "other"}`) ?? null)
  } else {
    const kind = str(fd, "benefit", 20)
    if (kind && price === null) price = (await getRates(org)).get(`allocation:${kind}`) ?? null
    if (kind) placement = kind === "hospitality" ? "hospitality" : null
  }
  if (!description) return { ok: false, message: "Describe the item, or pick it from your inventory." }
  if (price !== null && !Number.isFinite(price)) return { ok: false, message: "The price should be a number." }
  const quantity = Math.round(Number(str(fd, "quantity", 5) || "1"))
  const times = Math.round(Number(str(fd, "times", 5) || "1"))
  if (!Number.isFinite(quantity) || quantity < 1 || !Number.isFinite(times) || times < 1) return { ok: false, message: "Quantity and times should be whole numbers from 1." }
  const { count } = await supabase.from("proposal_lines").select("id", { count: "exact", head: true }).eq("proposal_id", proposalId)
  const { error } = await supabase.from("proposal_lines").insert({
    organisation_id: org,
    proposal_id: proposalId,
    inventory_item_id: itemId,
    description,
    placement,
    quantity,
    times,
    unit_label: str(fd, "unit_label", 60) || (times > 1 ? "per home match" : null),
    unit_price: price ?? 0,
    position: count ?? 0,
  })
  if (error) return { ok: false, message: "Couldn't add it. Try again." }
  refresh(proposalId)
  return { ok: true, message: price === null ? "Added. It has no price yet: set one, or add a rate to your rate card." : "Added." }
}

export async function updateLine(lineId: string, _prev: FormState, fd: FormData): Promise<FormState> {
  const { org } = await ctx()
  const description = str(fd, "description", 200)
  const quantity = Math.round(Number(str(fd, "quantity", 5)))
  const times = Math.round(Number(str(fd, "times", 5)))
  const price = parseMoney(str(fd, "unit_price", 30))
  if (!description || !Number.isFinite(quantity) || quantity < 1 || !Number.isFinite(times) || times < 1 || (price !== null && !Number.isFinite(price)))
    return { ok: false, message: "Check the description, numbers and price." }
  const { data } = await createAdminClient()
    .from("proposal_lines")
    .update({ description, quantity, times, unit_price: price ?? 0, unit_label: str(fd, "unit_label", 60) || null })
    .eq("id", lineId)
    .eq("organisation_id", org)
    .select("proposal_id")
    .maybeSingle()
  refresh(data?.proposal_id)
  return { ok: true, message: "Saved." }
}

export async function removeLine(lineId: string) {
  const { org } = await ctx()
  const { data } = await createAdminClient().from("proposal_lines").delete().eq("id", lineId).eq("organisation_id", org).select("proposal_id").maybeSingle()
  refresh(data?.proposal_id)
}

// Marks it sent (the link works whether or not this is pressed) and moves the deal to "Proposal sent".
export async function markSent(proposalId: string) {
  const { org, who } = await ctx()
  const supabase = createAdminClient()
  const p = await own(org, proposalId)
  if (!p) return
  const { data: lines } = await supabase.from("proposal_lines").select("id").eq("proposal_id", proposalId).limit(1)
  if (!lines?.length) return
  if (p.status === "draft") await supabase.from("proposals").update({ status: "sent", sent_at: new Date().toISOString() }).eq("id", proposalId)
  const { data: deal } = await supabase.from("deals").select("id, stage, partner_id").eq("id", p.deal_id).single()
  if (deal && ["lead", "contacted", "meeting"].includes(deal.stage)) {
    await supabase.from("deals").update({ stage: "proposal", updated_at: new Date().toISOString() }).eq("id", deal.id)
  }
  await supabase.from("deal_activities").insert({ organisation_id: org, deal_id: p.deal_id, kind: "system", body: `Proposal sent: ${p.title}`, created_by: who })
  await logActivity({ org, actor: who, action: "proposal.sent", entity: "proposal", entityId: proposalId, partnerId: deal?.partner_id, summary: `Sent proposal "${p.title}"` })
  refresh(proposalId, p.deal_id)
}

export async function deleteProposal(proposalId: string, _prev: FormState, fd: FormData): Promise<FormState> {
  const { org } = await ctx()
  if (fd.get("confirm") !== "on") return { ok: false, message: "Tick the box to confirm." }
  const p = await own(org, proposalId)
  if (!p) return { ok: false, message: "Already gone." }
  await createAdminClient().from("proposals").delete().eq("id", proposalId)
  refresh(undefined, p.deal_id)
  redirect(`/pipeline/${p.deal_id}`)
}

// Turns a proposal into a draft contract: the partner (created from the prospect if needed),
// one right per package line, and the club's standard clauses. Nothing is generated until it's signed.
const ALLOCATION_WORDS: [RegExp, string][] = [
  [/ticket|seat/i, "tickets"],
  [/hospitality|box|lounge|table|suite/i, "hospitality"],
  [/park/i, "parking"],
  [/experience|visit|mascot|meet|tour/i, "experience"],
]

function addYears(iso: string, years: number) {
  const d = new Date(`${iso}T00:00:00Z`)
  d.setUTCFullYear(d.getUTCFullYear() + years)
  d.setUTCDate(d.getUTCDate() - 1)
  return d.toISOString().slice(0, 10)
}

export async function draftContract(proposalId: string, _prev: FormState, fd: FormData): Promise<FormState> {
  const { org, who } = await ctx()
  const loaded = await loadProposal({ org, id: proposalId })
  if (!loaded) return { ok: false, message: "That proposal no longer exists." }
  const { proposal: p, lines, deal } = loaded
  if (p.contract_id) redirect(`/contracts/${p.contract_id}`)
  if (!lines.length) return { ok: false, message: "Add something to the package first." }
  if (!deal) return { ok: false, message: "This proposal isn't linked to a deal any more." }
  const supabase = createAdminClient()

  // Who the contract is with.
  let partnerId = deal.partner_id as string | null
  const prospect = deal.prospects as unknown as { id: string; name: string; contact_name: string | null; contact_email: string | null; sector: string | null; partner_id: string | null } | null
  if (!partnerId && prospect?.partner_id) partnerId = prospect.partner_id
  if (!partnerId && prospect) {
    const { data: existing } = await supabase.from("partners").select("id").eq("organisation_id", org).ilike("name", prospect.name).maybeSingle()
    if (existing) partnerId = existing.id
    else {
      const { data: created } = await supabase
        .from("partners")
        .insert({ organisation_id: org, name: prospect.name, contact_name: prospect.contact_name, contact_email: prospect.contact_email, category: prospect.sector })
        .select("id")
        .single()
      partnerId = created?.id ?? null
      if (partnerId)
        await logActivity({ org, actor: who, action: "partner.created", entity: "partner", entityId: partnerId, partnerId, summary: `Added ${prospect.name} as a partner from their proposal` })
    }
    if (partnerId) {
      await supabase.from("prospects").update({ partner_id: partnerId }).eq("id", prospect.id)
      await supabase.from("deals").update({ partner_id: partnerId, updated_at: new Date().toISOString() }).eq("id", deal.id)
    }
  }
  if (!partnerId) return { ok: false, message: "Couldn't work out who the contract is with." }

  const starts = isoDate(fd, "starts_on") ?? todayIso()
  const ends = addYears(starts, p.years)
  const perYear = totals(lines, p.discount_pct, 1).perYear
  const { data: contract, error } = await supabase
    .from("contracts")
    .insert({
      organisation_id: org,
      partner_id: partnerId,
      title: p.title,
      starts_on: starts,
      ends_on: ends,
      annual_value: Math.round(perYear * 100) / 100,
      status: "draft",
      track_from: starts,
      proposal_id: p.id,
      notes: `Drafted from the proposal "${p.title}"${p.status === "accepted" && p.responder_name ? `, accepted by ${p.responder_name}` : ""}.`,
    })
    .select("id")
    .single()
  if (error || !contract) return { ok: false, message: "Couldn't create the contract. Try again." }

  const factor = 1 - Number(p.discount_pct) / 100
  const rights = lines.map((l, i) => {
    const each = Math.round(Number(l.unit_price) * factor * 100) / 100
    // Hospitality from inventory (boxes, tables) is used on matches the partner picks, so it becomes an allocation.
    if (l.inventory_item_id && l.placement !== "hospitality") {
      return {
        organisation_id: org,
        contract_id: contract.id,
        kind: "deliverable",
        title: l.quantity > 1 ? `${l.quantity} × ${l.description}` : l.description,
        cadence: l.times > 1 ? "per_home_match" : "per_season",
        quantity: 1,
        placement: l.placement,
        requires_asset: true,
        inventory_item_id: l.inventory_item_id,
        units: l.quantity,
        unit_value: each * l.quantity,
        position: i,
      }
    }
    const kind = ALLOCATION_WORDS.find(([re]) => re.test(l.description))?.[1] ?? (l.placement === "hospitality" ? "hospitality" : null)
    if (kind) {
      return {
        organisation_id: org,
        contract_id: contract.id,
        kind: "allocation",
        title: l.description,
        cadence: "per_season",
        quantity: Math.min(1000, l.quantity * l.times),
        placement: kind === "hospitality" ? "hospitality" : null,
        requires_asset: false,
        allocation_kind: kind,
        unit_value: each,
        position: i,
      }
    }
    return {
      organisation_id: org,
      contract_id: contract.id,
      kind: "deliverable",
      title: l.quantity > 1 ? `${l.quantity} × ${l.description}` : l.description,
      cadence: l.times > 1 ? "per_home_match" : "per_season",
      quantity: 1,
      placement: l.placement ?? "other",
      requires_asset: false,
      unit_value: each * l.quantity,
      position: i,
    }
  })
  await supabase.from("contract_rights").insert(rights)
  const clauses = await addDefaultClauses(org, contract.id)
  await supabase.from("proposals").update({ contract_id: contract.id, updated_at: new Date().toISOString() }).eq("id", p.id)
  await supabase.from("deal_activities").insert({ organisation_id: org, deal_id: deal.id, kind: "system", body: `Contract drafted from the proposal (${rights.length} rights, ${clauses} standard clauses). Next: send it for signature.`, created_by: who })
  await supabase.from("deals").update({ next_step: "Send the contract for signature", updated_at: new Date().toISOString() }).eq("id", deal.id).neq("stage", "won")
  await logActivity({ org, actor: who, action: "contract.created", entity: "contract", entityId: contract.id, partnerId, summary: `Drafted contract "${p.title}" from its proposal` })
  refresh(p.id, deal.id)
  for (const path of ["/contracts", "/inventory", "/partners"]) revalidatePath(path)
  redirect(`/contracts/${contract.id}`)
}
