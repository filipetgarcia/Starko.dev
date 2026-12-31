"use server"

import { revalidatePath } from "next/cache"

import type { FormState } from "@/components/action-form"
import { logActivity } from "@/lib/activity"
import { addDefaultClauses, isTopic, sameWording } from "@/lib/clauses"
import { describeSync, syncContract } from "@/lib/contracts"
import { isoDate, str } from "@/lib/form-values"
import { todayIso } from "@/lib/format"
import { createAdminClient } from "@/lib/supabase/admin"
import { getActionWorkspace } from "@/lib/workspace"

async function ctx(min: "editor" | "admin" = "editor") {
  const w = await getActionWorkspace(min)
  return { org: w.organisation!.id, who: w.displayName }
}

const body = (fd: FormData) => String(fd.get("body") ?? "").replace(/\r\n/g, "\n").trim().slice(0, 20000)

function refreshContract(id?: string) {
  revalidatePath("/clauses")
  revalidatePath("/contracts")
  if (id) {
    revalidatePath(`/contracts/${id}`)
    revalidatePath(`/print/contract/${id}`)
  }
}

// ── Library (admins and owners only: this is the club's approved wording) ──

function readClause(fd: FormData) {
  const title = str(fd, "title", 160)
  const text = body(fd)
  const topic = str(fd, "topic", 20)
  if (!title) return { error: "Give the clause a title, e.g. Payment terms." }
  if (!text) return { error: "Write the clause wording." }
  return { row: { title, body: text, topic: isTopic(topic) ? topic : "general", include_by_default: fd.get("include_by_default") === "on" } }
}

export async function createClause(_prev: FormState, fd: FormData): Promise<FormState> {
  const { org, who } = await ctx("admin")
  const read = readClause(fd)
  if ("error" in read) return { ok: false, message: read.error! }
  const supabase = createAdminClient()
  const { count } = await supabase.from("clauses").select("id", { count: "exact", head: true }).eq("organisation_id", org)
  const { data, error } = await supabase
    .from("clauses")
    .insert({ organisation_id: org, ...read.row, position: count ?? 0, updated_by: who })
    .select("id")
    .single()
  if (error || !data) return { ok: false, message: "Couldn't save the clause. Try again." }
  await logActivity({ org, actor: who, action: "clause.created", entity: "clause", entityId: data.id, summary: `Added "${read.row.title}" to the clause library` })
  refreshContract()
  return { ok: true, message: "Added to the library." }
}

export async function updateClause(id: string, _prev: FormState, fd: FormData): Promise<FormState> {
  const { org, who } = await ctx("admin")
  const read = readClause(fd)
  if ("error" in read) return { ok: false, message: read.error! }
  const supabase = createAdminClient()
  const { data: before } = await supabase.from("clauses").select("body").eq("id", id).eq("organisation_id", org).maybeSingle()
  if (!before) return { ok: false, message: "That clause no longer exists." }
  await supabase
    .from("clauses")
    .update({ ...read.row, updated_by: who, updated_at: new Date().toISOString() })
    .eq("id", id)
    .eq("organisation_id", org)
  const changed = !sameWording(before.body, read.row.body)
  await logActivity({
    org,
    actor: who,
    action: "clause.updated",
    entity: "clause",
    entityId: id,
    summary: `${changed ? "Changed the wording of" : "Updated"} "${read.row.title}" in the clause library`,
  })
  refreshContract()
  return {
    ok: true,
    message: changed ? "Saved. Existing contracts keep their wording; drafts show that the standard has changed." : "Saved.",
  }
}

export async function deleteClause(id: string, _prev: FormState, fd: FormData): Promise<FormState> {
  const { org, who } = await ctx("admin")
  if (fd.get("confirm") !== "on") return { ok: false, message: "Tick the box to confirm." }
  const { data } = await createAdminClient().from("clauses").delete().eq("id", id).eq("organisation_id", org).select("title").maybeSingle()
  if (data) await logActivity({ org, actor: who, action: "clause.deleted", entity: "clause", entityId: id, summary: `Removed "${data.title}" from the clause library` })
  refreshContract()
  return { ok: true, message: "Removed. Contracts that use it keep their copy." }
}

// ── Clauses in a contract ──

async function ownContract(org: string, contractId: string) {
  const { data } = await createAdminClient().from("contracts").select("id, partner_id, title, status").eq("id", contractId).eq("organisation_id", org).maybeSingle()
  return data
}

export async function addStandardClauses(contractId: string): Promise<FormState> {
  const { org } = await ctx()
  if (!(await ownContract(org, contractId))) return { ok: false, message: "That contract no longer exists." }
  const n = await addDefaultClauses(org, contractId)
  refreshContract(contractId)
  return n ? { ok: true, message: `Added ${n} standard ${n === 1 ? "clause" : "clauses"}.` } : { ok: false, message: "The library has no standard clauses yet. Add some in Clause library." }
}

export async function addClause(contractId: string, _prev: FormState, fd: FormData): Promise<FormState> {
  const { org, who } = await ctx()
  const c = await ownContract(org, contractId)
  if (!c) return { ok: false, message: "That contract no longer exists." }
  const supabase = createAdminClient()
  const clauseId = str(fd, "clause_id", 40)
  let row: { clause_id: string | null; title: string; body: string }
  if (clauseId) {
    const { data: lib } = await supabase.from("clauses").select("id, title, body").eq("id", clauseId).eq("organisation_id", org).maybeSingle()
    if (!lib) return { ok: false, message: "Choose a clause from the library." }
    row = { clause_id: lib.id, title: lib.title, body: lib.body }
  } else {
    const title = str(fd, "title", 160)
    const text = body(fd)
    if (!title || !text) return { ok: false, message: "Pick a clause from the library, or write a title and wording for a one-off clause." }
    row = { clause_id: null, title, body: text }
  }
  const { count } = await supabase.from("contract_clauses").select("id", { count: "exact", head: true }).eq("contract_id", contractId)
  const { error } = await supabase.from("contract_clauses").insert({ organisation_id: org, contract_id: contractId, ...row, position: count ?? 0 })
  if (error) return { ok: false, message: "Couldn't add the clause." }
  await logActivity({ org, actor: who, action: "contract.clause_added", entity: "contract", entityId: contractId, partnerId: c.partner_id, summary: `Added clause "${row.title}" to "${c.title}"${row.clause_id ? "" : " (one-off wording)"}` })
  refreshContract(contractId)
  return { ok: true, message: "Clause added." }
}

export async function updateContractClause(id: string, _prev: FormState, fd: FormData): Promise<FormState> {
  const { org, who } = await ctx()
  const supabase = createAdminClient()
  const { data: cc } = await supabase.from("contract_clauses").select("id, contract_id, title, contracts(partner_id, title)").eq("id", id).eq("organisation_id", org).maybeSingle()
  if (!cc) return { ok: false, message: "That clause no longer exists." }
  const title = str(fd, "title", 160)
  const text = body(fd)
  if (!title || !text) return { ok: false, message: "A clause needs a title and wording." }
  await supabase.from("contract_clauses").update({ title, body: text }).eq("id", id)
  const k = cc.contracts as unknown as { partner_id: string; title: string }
  await logActivity({ org, actor: who, action: "contract.clause_edited", entity: "contract", entityId: cc.contract_id, partnerId: k.partner_id, summary: `Edited the wording of "${title}" in "${k.title}"` })
  refreshContract(cc.contract_id)
  return { ok: true, message: "Saved for this contract only." }
}

export async function resetContractClause(id: string): Promise<FormState> {
  const { org } = await ctx()
  const supabase = createAdminClient()
  const { data: cc } = await supabase.from("contract_clauses").select("id, contract_id, clause_id").eq("id", id).eq("organisation_id", org).maybeSingle()
  if (!cc?.clause_id) return { ok: false, message: "This clause isn't from the library." }
  const { data: lib } = await supabase.from("clauses").select("title, body").eq("id", cc.clause_id).maybeSingle()
  if (!lib) return { ok: false, message: "The library clause has been removed." }
  await supabase.from("contract_clauses").update({ title: lib.title, body: lib.body }).eq("id", id)
  refreshContract(cc.contract_id)
  return { ok: true, message: "Back to the standard wording." }
}

export async function removeContractClause(id: string): Promise<FormState> {
  const { org, who } = await ctx()
  const { data } = await createAdminClient().from("contract_clauses").delete().eq("id", id).eq("organisation_id", org).select("contract_id, title").maybeSingle()
  if (data) {
    await logActivity({ org, actor: who, action: "contract.clause_removed", entity: "contract", entityId: data.contract_id, summary: `Removed clause "${data.title}"` })
    refreshContract(data.contract_id)
  }
  return { ok: true, message: "Removed." }
}

export async function moveContractClause(id: string, dir: -1 | 1) {
  const { org } = await ctx()
  const supabase = createAdminClient()
  const { data: cc } = await supabase.from("contract_clauses").select("id, contract_id").eq("id", id).eq("organisation_id", org).maybeSingle()
  if (!cc) return
  const { data: all } = await supabase.from("contract_clauses").select("id").eq("contract_id", cc.contract_id).order("position").order("created_at")
  const ids = (all ?? []).map((r) => r.id)
  const i = ids.indexOf(id)
  const j = i + dir
  if (i < 0 || j < 0 || j >= ids.length) return
  ;[ids[i], ids[j]] = [ids[j], ids[i]]
  await Promise.all(ids.map((cid, pos) => supabase.from("contract_clauses").update({ position: pos }).eq("id", cid)))
  refreshContract(cc.contract_id)
}

// ── Signing ──

export async function markSigned(contractId: string, _prev: FormState, fd: FormData): Promise<FormState> {
  const { org, who } = await ctx()
  const c = await ownContract(org, contractId)
  if (!c) return { ok: false, message: "That contract no longer exists." }
  const signed = isoDate(fd, "signed_on") ?? todayIso()
  const supabase = createAdminClient()
  await supabase.from("contracts").update({ status: "active", signed_on: signed }).eq("id", contractId)
  // A signed contract closes the deal it came from.
  const { data: k } = await supabase.from("contracts").select("proposal_id, annual_value").eq("id", contractId).single()
  if (k?.proposal_id) {
    const { data: p } = await supabase.from("proposals").select("deal_id").eq("id", k.proposal_id).maybeSingle()
    if (p?.deal_id) {
      const { data: deal } = await supabase.from("deals").select("stage").eq("id", p.deal_id).maybeSingle()
      if (deal && deal.stage !== "won") {
        await supabase
          .from("deals")
          .update({ stage: "won", closed_at: new Date().toISOString(), next_step: null, next_step_due: null, annual_value: k.annual_value, updated_at: new Date().toISOString() })
          .eq("id", p.deal_id)
        await supabase.from("deal_activities").insert({ organisation_id: org, deal_id: p.deal_id, kind: "stage", body: `Contract "${c.title}" signed. Deal won.`, created_by: who })
        revalidatePath(`/pipeline/${p.deal_id}`)
        revalidatePath("/pipeline")
      }
    }
  }
  const sync = await syncContract(org, contractId)
  await logActivity({ org, actor: who, action: "contract.signed", entity: "contract", entityId: contractId, partnerId: c.partner_id, summary: `Marked "${c.title}" as signed (${signed}). Deliverables created.` })
  refreshContract(contractId)
  for (const p of ["/obligations", "/overview", "/inventory", "/fixtures"]) revalidatePath(p)
  revalidatePath(`/partners/${c.partner_id}`)
  return { ok: true, message: `Signed and active. ${describeSync(sync)}.` }
}
