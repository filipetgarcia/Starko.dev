"use server"

import { revalidatePath } from "next/cache"
import { redirect } from "next/navigation"

import type { FormState } from "@/components/action-form"
import { logActivity } from "@/lib/activity"
import { addDays, todayIso } from "@/lib/format"
import { isoDate, str } from "@/lib/form-values"
import { parseMoney } from "@/lib/money"
import { draftIntro, loadProposal } from "@/lib/proposals"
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
