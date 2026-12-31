"use server"

import { revalidatePath } from "next/cache"
import { redirect } from "next/navigation"

import type { FormState } from "@/components/action-form"
import { logActivity } from "@/lib/activity"
import { describeSync, syncContract, syncOrgContracts } from "@/lib/contracts"
import { isoDate, optStr, str } from "@/lib/form-values"
import { parseMoney } from "@/lib/money"
import { createAdminClient } from "@/lib/supabase/admin"
import { getActionWorkspace } from "@/lib/workspace"

const PLACEMENTS = new Set(["led", "in_bowl", "concourse", "boards", "surface", "kit", "naming", "broadcast", "social", "hospitality", "print", "other"])
const CADENCES = new Set(["per_home_match", "per_match", "per_month", "per_season", "once"])
const ALLOCATION_KINDS = new Set(["tickets", "hospitality", "parking", "experience", "other"])
const STATUSES = new Set(["draft", "active", "ended"])

async function org() {
  return (await getActionWorkspace()).organisation!.id
}

async function ctxW() {
  const w = await getActionWorkspace()
  return { orgId: w.organisation!.id, who: w.displayName }
}

const log = (orgId: string, who: string, action: string, summary: string, partnerId?: string | null, entityId?: string | null) =>
  logActivity({ org: orgId, actor: who, action, entity: action.startsWith("right") ? "right" : "contract", entityId, partnerId, summary })

function refresh(contractId?: string, partnerId?: string) {
  for (const p of ["/contracts", "/inventory", "/obligations", "/overview", "/partners", "/fixtures", "/reports"]) revalidatePath(p)
  if (contractId) revalidatePath(`/contracts/${contractId}`)
  if (partnerId) revalidatePath(`/partners/${partnerId}`)
}

// Removes what a right generated that hasn't been delivered or proven yet. Delivered history stays.
async function clearGenerated(orgId: string, rightIds: string[]) {
  if (!rightIds.length) return
  const supabase = createAdminClient()
  const { data } = await supabase
    .from("obligations")
    .select("id, status, proof(id)")
    .eq("organisation_id", orgId)
    .in("contract_right_id", rightIds)
  const removable = (data ?? []).filter((o) => o.status !== "delivered" && !(o.proof as unknown[]).length).map((o) => o.id)
  if (removable.length) await supabase.from("obligations").delete().in("id", removable)
  const { data: allocs } = await supabase
    .from("allocations")
    .select("id, allocation_requests(id)")
    .eq("organisation_id", orgId)
    .in("contract_right_id", rightIds)
  const unusedAllocs = (allocs ?? []).filter((a) => !(a.allocation_requests as unknown[]).length).map((a) => a.id)
  if (unusedAllocs.length) await supabase.from("allocations").delete().in("id", unusedAllocs)
}

function readContract(fd: FormData) {
  const starts = isoDate(fd, "starts_on")
  const ends = isoDate(fd, "ends_on")
  const value = parseMoney(str(fd, "annual_value", 30))
  if (!str(fd, "title", 160)) return { error: "Give the contract a name, e.g. Principal partnership 2026–28." }
  if (!starts || !ends) return { error: "Set the start and end dates." }
  if (ends < starts) return { error: "The end date is before the start date." }
  if (value !== null && (!Number.isFinite(value) || value < 0)) return { error: "The yearly value should be a number, e.g. 25000." }
  const status = str(fd, "status", 10)
  return {
    row: {
      title: str(fd, "title", 160),
      starts_on: starts,
      ends_on: ends,
      annual_value: value,
      status: STATUSES.has(status) ? status : "active",
      notes: optStr(fd, "notes", 2000),
      track_from: isoDate(fd, "track_from"),
      category_exclusive: fd.get("category_exclusive") === "on",
    },
  }
}

export async function createContract(_prev: FormState, fd: FormData): Promise<FormState> {
  const { orgId, who } = await ctxW()
  const supabase = createAdminClient()
  const partnerId = str(fd, "partner_id", 40)
  const { data: partner } = await supabase.from("partners").select("id").eq("id", partnerId).eq("organisation_id", orgId).maybeSingle()
  if (!partner) return { ok: false, message: "Choose a partner." }
  const read = readContract(fd)
  if ("error" in read) return { ok: false, message: read.error! }
  const { data, error } = await supabase
    .from("contracts")
    .insert({ organisation_id: orgId, partner_id: partnerId, ...read.row })
    .select("id")
    .single()
  if (error || !data) return { ok: false, message: "Couldn't save the contract. Try again." }
  await log(orgId, who, "contract.created", `Created contract "${read.row.title}" (${read.row.starts_on} to ${read.row.ends_on})`, partnerId, data.id)
  refresh(undefined, partnerId)
  redirect(`/contracts/${data.id}`)
}

export async function updateContract(contractId: string, _prev: FormState, fd: FormData): Promise<FormState> {
  const { orgId, who } = await ctxW()
  const read = readContract(fd)
  if ("error" in read) return { ok: false, message: read.error! }
  const { data, error } = await createAdminClient()
    .from("contracts")
    .update(read.row)
    .eq("id", contractId)
    .eq("organisation_id", orgId)
    .select("partner_id")
    .maybeSingle()
  if (error || !data) return { ok: false, message: "Couldn't save the changes." }
  const sync = await syncContract(orgId, contractId)
  await log(orgId, who, "contract.updated", `Updated contract "${read.row.title}" (${read.row.status})`, data.partner_id, contractId)
  refresh(contractId, data.partner_id)
  return { ok: true, message: `Saved. ${describeSync(sync)}.` }
}

export async function deleteContract(contractId: string, _prev: FormState, fd: FormData): Promise<FormState> {
  const { orgId, who } = await ctxW()
  if (fd.get("confirm") !== "on") return { ok: false, message: "Tick the box to confirm." }
  const supabase = createAdminClient()
  const { data: rights } = await supabase.from("contract_rights").select("id").eq("contract_id", contractId).eq("organisation_id", orgId)
  await clearGenerated(orgId, (rights ?? []).map((r) => r.id))
  const { data } = await supabase.from("contracts").delete().eq("id", contractId).eq("organisation_id", orgId).select("partner_id, title").maybeSingle()
  if (data) await log(orgId, who, "contract.deleted", `Deleted contract "${data.title}"`, data.partner_id)
  refresh(undefined, data?.partner_id)
  redirect("/contracts")
}

async function readRight(orgId: string, fd: FormData) {
  const kind = fd.get("kind") === "allocation" ? "allocation" : "deliverable"
  const title = str(fd, "title", 200)
  if (!title) return { error: kind === "allocation" ? "Name the allocation, e.g. Matchday tickets." : "Describe the right, e.g. LED rotation 2 × 30 seconds." }
  const quantity = Math.round(Number(str(fd, "quantity", 6) || "1"))
  if (!Number.isFinite(quantity) || quantity < 1 || quantity > 1000) return { error: "Quantity should be a whole number from 1." }
  const cadence = str(fd, "cadence", 20)
  const placement = str(fd, "placement", 20)
  const inventoryId = str(fd, "inventory_item_id", 40) || null
  if (inventoryId) {
    const { data } = await createAdminClient().from("inventory_items").select("id").eq("id", inventoryId).eq("organisation_id", orgId).maybeSingle()
    if (!data) return { error: "Choose inventory from the list." }
  }
  const unitsRaw = str(fd, "units", 6)
  const units = unitsRaw ? Math.round(Number(unitsRaw)) : null
  if (units !== null && (!Number.isFinite(units) || units < 1)) return { error: "Inventory used should be a whole number from 1." }
  const allocationKind = str(fd, "allocation_kind", 20)
  const due = isoDate(fd, "due_date")
  if (kind === "deliverable" && cadence === "once" && !due) return { error: "Set the date for a one-off right." }
  const unitValue = parseMoney(str(fd, "unit_value", 30))
  if (unitValue !== null && !Number.isFinite(unitValue)) return { error: "The value should be a number, e.g. 300." }
  return {
    row: {
      kind,
      title,
      quantity,
      cadence: kind === "allocation" ? "per_season" : CADENCES.has(cadence) ? cadence : "per_home_match",
      competition: optStr(fd, "competition", 80),
      placement: PLACEMENTS.has(placement) ? placement : "other",
      source: fd.get("source") === "league" ? "league" : "contract",
      requires_asset: fd.get("requires_asset") === "on",
      due_date: due,
      inventory_item_id: kind === "deliverable" ? inventoryId : null,
      units: kind === "deliverable" && inventoryId ? (units ?? 1) : null,
      allocation_kind: kind === "allocation" ? (ALLOCATION_KINDS.has(allocationKind) ? allocationKind : "tickets") : null,
      unit_value: kind === "deliverable" ? unitValue : null,
    },
  }
}

export async function addRight(contractId: string, _prev: FormState, fd: FormData): Promise<FormState> {
  const { orgId, who } = await ctxW()
  const supabase = createAdminClient()
  const { data: contract } = await supabase.from("contracts").select("id, partner_id").eq("id", contractId).eq("organisation_id", orgId).maybeSingle()
  if (!contract) return { ok: false, message: "That contract no longer exists." }
  const read = await readRight(orgId, fd)
  if ("error" in read) return { ok: false, message: read.error! }
  const { count } = await supabase.from("contract_rights").select("id", { count: "exact", head: true }).eq("contract_id", contractId)
  const { error } = await supabase
    .from("contract_rights")
    .insert({ organisation_id: orgId, contract_id: contractId, position: count ?? 0, ...read.row })
  if (error) return { ok: false, message: "Couldn't add it. Try again." }
  const sync = await syncContract(orgId, contractId)
  await log(orgId, who, "right.added", `Added "${read.row.title}" to a contract. ${describeSync(sync)}`, contract.partner_id, contractId)
  refresh(contractId, contract.partner_id)
  return { ok: true, message: `Added. ${describeSync(sync)}.` }
}

export async function updateRight(rightId: string, _prev: FormState, fd: FormData): Promise<FormState> {
  const { orgId, who } = await ctxW()
  const read = await readRight(orgId, fd)
  if ("error" in read) return { ok: false, message: read.error! }
  const supabase = createAdminClient()
  const { data: before } = await supabase.from("contract_rights").select("kind").eq("id", rightId).eq("organisation_id", orgId).maybeSingle()
  if (!before) return { ok: false, message: "That right no longer exists." }
  // Switching between a deliverable and an allocation starts it afresh.
  if (before.kind !== read.row.kind) await clearGenerated(orgId, [rightId])
  const { data } = await supabase
    .from("contract_rights")
    .update(read.row)
    .eq("id", rightId)
    .eq("organisation_id", orgId)
    .select("contract_id, contracts(partner_id)")
    .maybeSingle()
  if (!data) return { ok: false, message: "Couldn't save the changes." }
  const sync = await syncContract(orgId, data.contract_id)
  const pid = (data.contracts as unknown as { partner_id: string } | null)?.partner_id
  await log(orgId, who, "right.updated", `Changed "${read.row.title}". ${describeSync(sync)}`, pid, data.contract_id)
  refresh(data.contract_id, pid)
  return { ok: true, message: `Saved. ${describeSync(sync)}.` }
}

export async function deleteRight(rightId: string): Promise<FormState> {
  const { orgId, who } = await ctxW()
  const supabase = createAdminClient()
  await clearGenerated(orgId, [rightId])
  const { data } = await supabase.from("contract_rights").delete().eq("id", rightId).eq("organisation_id", orgId).select("contract_id, title, contracts(partner_id)").maybeSingle()
  if (data) await log(orgId, who, "right.deleted", `Removed "${data.title}" from a contract`, (data.contracts as unknown as { partner_id: string } | null)?.partner_id, data.contract_id)
  refresh(data?.contract_id)
  return { ok: true, message: "Removed. Anything already delivered stays in the history." }
}

export async function syncNow(contractId: string): Promise<FormState> {
  const orgId = await org()
  const result = await syncContract(orgId, contractId)
  refresh(contractId)
  return { ok: true, message: `${describeSync(result)}.` }
}

export async function syncAll(): Promise<FormState> {
  const orgId = await org()
  const result = await syncOrgContracts(orgId)
  refresh()
  return { ok: true, message: `${describeSync(result)}.` }
}

// ── Inventory ─────────────────────────────────────────────────

function readItem(fd: FormData) {
  const name = str(fd, "name", 120)
  const capacity = Math.round(Number(str(fd, "capacity_per_match", 6)))
  const placement = str(fd, "placement", 20)
  if (!name) return { error: "Name it, e.g. LED rotation slots." }
  if (!Number.isFinite(capacity) || capacity < 1) return { error: "How many are available each match? A whole number from 1." }
  const rate = parseMoney(str(fd, "rate", 30))
  if (rate !== null && !Number.isFinite(rate)) return { error: "The rate should be a number, e.g. 250." }
  return {
    row: {
      name,
      rate,
      capacity_per_match: capacity,
      unit: str(fd, "unit", 30) || "slots",
      placement: PLACEMENTS.has(placement) ? placement : "other",
      notes: optStr(fd, "notes", 500),
    },
  }
}

export async function createItem(_prev: FormState, fd: FormData): Promise<FormState> {
  const orgId = await org()
  const read = readItem(fd)
  if ("error" in read) return { ok: false, message: read.error! }
  const { error } = await createAdminClient().from("inventory_items").insert({ organisation_id: orgId, ...read.row })
  if (error) return { ok: false, message: "Couldn't add it. Try again." }
  refresh()
  return { ok: true, message: "Added." }
}

export async function updateItem(itemId: string, _prev: FormState, fd: FormData): Promise<FormState> {
  const orgId = await org()
  const read = readItem(fd)
  if ("error" in read) return { ok: false, message: read.error! }
  await createAdminClient().from("inventory_items").update(read.row).eq("id", itemId).eq("organisation_id", orgId)
  refresh()
  return { ok: true, message: "Saved." }
}

export async function deleteItem(itemId: string): Promise<FormState> {
  const orgId = await org()
  await createAdminClient().from("inventory_items").delete().eq("id", itemId).eq("organisation_id", orgId)
  refresh()
  return { ok: true, message: "Removed. Rights that used it are kept." }
}
