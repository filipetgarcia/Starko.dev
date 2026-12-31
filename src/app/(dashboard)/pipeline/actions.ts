"use server"

import { revalidatePath } from "next/cache"
import { redirect } from "next/navigation"

import type { FormState } from "@/components/action-form"
import { email as readEmail, isoDate, optStr, str } from "@/lib/form-values"
import { logActivity } from "@/lib/activity"
import { parseMoney } from "@/lib/money"
import { refreshIntel } from "@/lib/intel"
import { OPEN_STAGES, stageLabel, type Stage } from "@/lib/pipeline"
import { createAdminClient } from "@/lib/supabase/admin"
import { getActionWorkspace } from "@/lib/workspace"

const STAGE_SET = new Set<Stage>(["lead", "contacted", "meeting", "proposal", "negotiation", "won", "lost"])
const KINDS = new Set(["new", "renewal", "upsell"])

async function ctx() {
  const w = await getActionWorkspace()
  return { org: w.organisation!.id, who: w.displayName }
}

function refresh(dealId?: string) {
  revalidatePath("/pipeline")
  revalidatePath("/intelligence")
  revalidatePath("/overview")
  if (dealId) revalidatePath(`/pipeline/${dealId}`)
}

function readValue(fd: FormData) {
  const n = parseMoney(str(fd, "annual_value", 30))
  return n === null || Number.isFinite(n) ? { value: n } : { error: "The value should be a number, e.g. 15000." }
}

async function log(org: string, dealId: string, kind: string, body: string, who: string | null) {
  const supabase = createAdminClient()
  await supabase.from("deal_activities").insert({ organisation_id: org, deal_id: dealId, kind, body: body.slice(0, 2000), created_by: who })
  if (kind === "stage" || kind === "system") {
    const { data: d } = await supabase.from("deals").select("title, partner_id").eq("id", dealId).maybeSingle()
    await logActivity({ org, actor: who ?? "Someone", action: `deal.${kind}`, entity: "deal", entityId: dealId, partnerId: d?.partner_id, summary: `${d?.title ?? "Deal"}: ${body}` })
  }
}

// New deal, for an existing partner or a new company (which becomes a prospect).
export async function createDeal(_prev: FormState, fd: FormData): Promise<FormState> {
  const { org, who } = await ctx()
  const supabase = createAdminClient()
  const partnerId = str(fd, "partner_id", 40) || null
  const newCompany = str(fd, "company", 120)
  if (!partnerId && !newCompany) return { ok: false, message: "Choose a partner, or type the name of a new company." }
  const v = readValue(fd)
  if ("error" in v) return { ok: false, message: v.error! }
  const em = readEmail(fd, "contact_email")
  if (!em.ok) return { ok: false, message: "The contact email doesn't look right." }

  let prospectId: string | null = null
  if (partnerId) {
    const { data } = await supabase.from("partners").select("id").eq("id", partnerId).eq("organisation_id", org).maybeSingle()
    if (!data) return { ok: false, message: "Choose a partner from the list." }
  } else {
    const { data: existing } = await supabase.from("prospects").select("id").eq("organisation_id", org).ilike("name", newCompany).maybeSingle()
    if (existing) prospectId = existing.id
    else {
      const { data, error } = await supabase
        .from("prospects")
        .insert({
          organisation_id: org,
          name: newCompany,
          contact_name: optStr(fd, "contact_name", 80),
          contact_email: em.value,
          website: optStr(fd, "website", 200),
          sector: optStr(fd, "sector", 80),
        })
        .select("id")
        .single()
      if (error || !data) return { ok: false, message: "Couldn't save the company. Try again." }
      prospectId = data.id
    }
  }

  const kind = str(fd, "kind", 10)
  const title = str(fd, "title", 160) || (partnerId ? "Upsell" : `${newCompany} partnership`)
  const { data, error } = await supabase
    .from("deals")
    .insert({
      organisation_id: org,
      kind: KINDS.has(kind) ? kind : partnerId ? "upsell" : "new",
      title,
      partner_id: partnerId,
      prospect_id: prospectId,
      stage: "lead",
      annual_value: v.value,
      expected_close: isoDate(fd, "expected_close"),
      next_step: optStr(fd, "next_step", 200),
      next_step_due: isoDate(fd, "next_step_due"),
      owner_name: who,
    })
    .select("id")
    .single()
  if (error || !data) return { ok: false, message: "Couldn't save the deal. Try again." }
  await log(org, data.id, "system", "Deal created", who)
  // A new company starts being watched for news straight away.
  if (prospectId) await refreshIntel(org, { prospectId, limit: 1 }).catch(() => null)
  refresh()
  redirect(`/pipeline/${data.id}`)
}

export async function updateDeal(dealId: string, _prev: FormState, fd: FormData): Promise<FormState> {
  const { org } = await ctx()
  const v = readValue(fd)
  if ("error" in v) return { ok: false, message: v.error! }
  const title = str(fd, "title", 160)
  if (!title) return { ok: false, message: "Give the deal a name." }
  const kind = str(fd, "kind", 10)
  const { error } = await createAdminClient()
    .from("deals")
    .update({
      title,
      kind: KINDS.has(kind) ? kind : "new",
      annual_value: v.value,
      expected_close: isoDate(fd, "expected_close"),
      owner_name: optStr(fd, "owner_name", 80),
      updated_at: new Date().toISOString(),
    })
    .eq("id", dealId)
    .eq("organisation_id", org)
  if (error) return { ok: false, message: "Couldn't save." }
  refresh(dealId)
  return { ok: true, message: "Saved." }
}

export async function setNextStep(dealId: string, _prev: FormState, fd: FormData): Promise<FormState> {
  const { org, who } = await ctx()
  const step = optStr(fd, "next_step", 200)
  await createAdminClient()
    .from("deals")
    .update({ next_step: step, next_step_due: isoDate(fd, "next_step_due"), updated_at: new Date().toISOString() })
    .eq("id", dealId)
    .eq("organisation_id", org)
  if (step) await log(org, dealId, "system", `Next step: ${step}`, who)
  refresh(dealId)
  return { ok: true, message: "Next step saved." }
}

export async function moveStage(dealId: string, stage: Stage) {
  const { org, who } = await ctx()
  if (!STAGE_SET.has(stage)) return
  const supabase = createAdminClient()
  const { data: deal } = await supabase.from("deals").select("stage").eq("id", dealId).eq("organisation_id", org).maybeSingle()
  if (!deal || deal.stage === stage) return
  await supabase
    .from("deals")
    .update({
      stage,
      closed_at: OPEN_STAGES.includes(stage) ? null : new Date().toISOString(),
      updated_at: new Date().toISOString(),
    })
    .eq("id", dealId)
  await log(org, dealId, "stage", `${stageLabel(deal.stage as Stage)} → ${stageLabel(stage)}`, who)
  refresh(dealId)
}

export async function markLost(dealId: string, _prev: FormState, fd: FormData): Promise<FormState> {
  const { org, who } = await ctx()
  const reason = optStr(fd, "lost_reason", 300)
  await createAdminClient()
    .from("deals")
    .update({ stage: "lost", lost_reason: reason, closed_at: new Date().toISOString(), updated_at: new Date().toISOString() })
    .eq("id", dealId)
    .eq("organisation_id", org)
  await log(org, dealId, "stage", `Marked lost${reason ? `: ${reason}` : ""}`, who)
  refresh(dealId)
  return { ok: true, message: "Marked as lost." }
}

export async function addActivity(dealId: string, _prev: FormState, fd: FormData): Promise<FormState> {
  const { org, who } = await ctx()
  const body = str(fd, "body", 2000)
  if (!body) return { ok: false, message: "Write what happened." }
  const kind = str(fd, "kind", 10)
  const { data } = await createAdminClient().from("deals").select("id").eq("id", dealId).eq("organisation_id", org).maybeSingle()
  if (!data) return { ok: false, message: "That deal no longer exists." }
  await log(org, dealId, ["note", "call", "email", "meeting"].includes(kind) ? kind : "note", body, who)
  await createAdminClient().from("deals").update({ updated_at: new Date().toISOString() }).eq("id", dealId)
  refresh(dealId)
  return { ok: true, message: "Added." }
}

// A won deal with a new company: make them a partner, ready for a contract.
export async function convertToPartner(dealId: string) {
  const { org, who } = await ctx()
  const supabase = createAdminClient()
  const { data: deal } = await supabase
    .from("deals")
    .select("id, prospect_id, partner_id, prospects(name, contact_name, contact_email)")
    .eq("id", dealId)
    .eq("organisation_id", org)
    .maybeSingle()
  if (!deal || deal.partner_id || !deal.prospect_id) return
  const p = deal.prospects as unknown as { name: string; contact_name: string | null; contact_email: string | null }
  const { data: partner } = await supabase
    .from("partners")
    .insert({ organisation_id: org, name: p.name, contact_name: p.contact_name, contact_email: p.contact_email })
    .select("id")
    .single()
  if (!partner) return
  await supabase.from("prospects").update({ partner_id: partner.id }).eq("id", deal.prospect_id)
  await supabase.from("deals").update({ partner_id: partner.id, updated_at: new Date().toISOString() }).eq("id", dealId)
  await supabase.from("intel_items").update({ partner_id: partner.id, prospect_id: null }).eq("prospect_id", deal.prospect_id)
  await log(org, dealId, "system", `${p.name} added as a partner`, who)
  refresh(dealId)
  revalidatePath("/partners")
  redirect(`/contracts?partner=${partner.id}`)
}

export async function deleteDeal(dealId: string, _prev: FormState, fd: FormData): Promise<FormState> {
  const { org, who } = await ctx()
  if (fd.get("confirm") !== "on") return { ok: false, message: "Tick the box to confirm." }
  const { data: gone } = await createAdminClient().from("deals").delete().eq("id", dealId).eq("organisation_id", org).select("title, partner_id").maybeSingle()
  if (gone) await logActivity({ org, actor: who, action: "deal.deleted", entity: "deal", partnerId: gone.partner_id, summary: `Deleted deal "${gone.title}"` })
  refresh()
  redirect("/pipeline")
}

// ── People at the company ──

export async function addContact(dealId: string, _prev: FormState, fd: FormData): Promise<FormState> {
  const { org, who } = await ctx()
  const supabase = createAdminClient()
  const { data: deal } = await supabase.from("deals").select("id, partner_id, prospect_id").eq("id", dealId).eq("organisation_id", org).maybeSingle()
  if (!deal) return { ok: false, message: "That deal no longer exists." }
  const name = str(fd, "name", 120)
  if (!name) return { ok: false, message: "Add their name." }
  const mail = readEmail(fd, "email")
  if (!mail.ok) return { ok: false, message: "That email address doesn't look right." }
  const linkedin = str(fd, "linkedin_url", 300)
  if (linkedin && !/^https?:\/\//.test(linkedin)) return { ok: false, message: "The LinkedIn link should start with https://" }
  const { error } = await supabase.from("contacts").insert({
    organisation_id: org,
    partner_id: deal.partner_id,
    prospect_id: deal.partner_id ? null : deal.prospect_id,
    name,
    role: optStr(fd, "role", 120),
    email: mail.value,
    phone: optStr(fd, "phone", 40),
    linkedin_url: linkedin || null,
    notes: optStr(fd, "notes", 1000),
    is_decision_maker: fd.get("is_decision_maker") === "on",
    created_by: who,
  })
  if (error) return { ok: false, message: "Couldn't save the contact." }
  refresh(dealId)
  if (deal.partner_id) revalidatePath(`/partners/${deal.partner_id}`)
  return { ok: true, message: `Added ${name}.` }
}

export async function removeContact(dealId: string, contactId: string) {
  const { org } = await ctx()
  await createAdminClient().from("contacts").delete().eq("id", contactId).eq("organisation_id", org)
  refresh(dealId)
}

// ── Season targets ──

export async function saveTargets(seasonStart: string, _prev: FormState, fd: FormData): Promise<FormState> {
  const { org, who } = await ctx()
  if (!/^\d{4}-07-01$/.test(seasonStart)) return { ok: false, message: "Unknown season." }
  const supabase = createAdminClient()
  const rows: { owner_name: string | null; amount: number }[] = []
  const club = parseMoney(str(fd, "club", 30))
  if (club !== null) {
    if (!Number.isFinite(club) || club < 0) return { ok: false, message: "The club target should be a number, e.g. 250000." }
    rows.push({ owner_name: null, amount: club })
  }
  for (const [k, v] of fd.entries()) {
    if (!k.startsWith("owner:")) continue
    const owner = k.slice(6).slice(0, 120)
    const n = parseMoney(String(v).trim())
    if (n === null) continue
    if (!Number.isFinite(n) || n < 0) return { ok: false, message: `The target for ${owner} should be a number.` }
    rows.push({ owner_name: owner, amount: n })
  }
  const newOwner = str(fd, "new_owner", 120)
  const newAmount = parseMoney(str(fd, "new_amount", 30))
  if (newOwner && newAmount !== null && Number.isFinite(newAmount)) rows.push({ owner_name: newOwner, amount: newAmount })
  await supabase.from("sales_targets").delete().eq("organisation_id", org).eq("season_start", seasonStart)
  if (rows.length) await supabase.from("sales_targets").insert(rows.map((r) => ({ organisation_id: org, season_start: seasonStart, ...r })))
  await logActivity({ org, actor: who, action: "targets.updated", entity: "settings", summary: `Updated sales targets for the season starting ${seasonStart}` })
  refresh()
  return { ok: true, message: rows.length ? "Targets saved." : "Targets cleared." }
}
