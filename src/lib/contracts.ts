import { seasonOf } from "@/lib/reports"
import { dayIn } from "@/lib/tz"
import { createAdminClient } from "@/lib/supabase/admin"

export type Cadence = "per_home_match" | "per_match" | "per_month" | "per_season" | "once"

export const CADENCE_LABELS: Record<Cadence, string> = {
  per_home_match: "Every home match",
  per_match: "Every match, home and away",
  per_month: "Every month",
  per_season: "Once a season",
  once: "Once, on a date",
}

export const PLACEMENT_LABELS: Record<string, string> = {
  led: "LED boards",
  in_bowl: "In-bowl screen",
  concourse: "Concourse screens",
  boards: "Perimeter / dasher boards",
  surface: "Ice or pitch logos",
  kit: "Kit and shirt",
  naming: "Naming rights",
  broadcast: "Broadcast and streaming",
  social: "Social",
  hospitality: "Hospitality",
  print: "Print",
  other: "Other",
}

export type Right = {
  id: string
  contract_id: string
  kind: "deliverable" | "allocation"
  title: string
  cadence: Cadence
  quantity: number
  competition: string | null
  placement: string | null
  source: "contract" | "league"
  requires_asset: boolean
  due_date: string | null
  inventory_item_id: string | null
  units: number | null
  allocation_kind: string | null
  unit_value: number | null
  position: number
}

export const RIGHT_COLUMNS =
  "id, contract_id, kind, title, cadence, quantity, competition, placement, source, requires_asset, due_date, inventory_item_id, units, allocation_kind, unit_value, position"

// The match day in the club's own time zone (a late kickoff in one zone can be the next day in UTC).
export const londonDay = (iso: string, tz = "Europe/London") => dayIn(iso, tz)

function monthEnds(from: string, to: string) {
  const out: string[] = []
  let [y, m] = from.split("-").map(Number)
  for (let guard = 0; guard < 120; guard++) {
    const last = new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10)
    out.push(last < to ? last : to)
    if (last >= to) break
    m++
    if (m > 12) {
      m = 1
      y++
    }
  }
  return out
}

type Desired = { key: string; fixture_id: string | null; due_date: string; count: number }

export type SyncResult = { created: number; updated: number; removed: number; allocations: number }

// Brings a contract's generated deliverables and allocations in line with its rights and the fixture list.
// Never touches anything already delivered or with proof attached.
export async function syncContract(org: string, contractId: string): Promise<SyncResult> {
  const supabase = createAdminClient()
  const result: SyncResult = { created: 0, updated: 0, removed: 0, allocations: 0 }
  const [{ data: contract }, { data: orgRow }] = await Promise.all([
    supabase.from("contracts").select("id, partner_id, starts_on, ends_on, status, track_from").eq("id", contractId).eq("organisation_id", org).maybeSingle(),
    supabase.from("organisations").select("timezone").eq("id", org).single(),
  ])
  if (!contract) return result
  const tz = orgRow?.timezone ?? "Europe/London"

  const { data: rightsData } = await supabase.from("contract_rights").select(RIGHT_COLUMNS).eq("contract_id", contractId)
  const rights = (rightsData ?? []) as Right[]
  // Drafts generate nothing yet; ended contracts keep what they have.
  if (contract.status !== "active" || !rights.length) return result

  // Nothing is created for dates before the contract started being tracked in Starko.
  const from = contract.track_from && contract.track_from > contract.starts_on ? contract.track_from : contract.starts_on
  const [{ data: fixtures }, { data: existingData }, { data: allocs }] = await Promise.all([
    supabase
      .from("fixtures")
      .select("id, kickoff, is_home, competition")
      .eq("organisation_id", org)
      .gte("kickoff", `${from}T00:00:00Z`)
      .lte("kickoff", `${contract.ends_on}T23:59:59Z`),
    supabase
      .from("obligations")
      .select("id, contract_right_id, fixture_id, due_date, status, title, placement, requires_asset, source, proof(id)")
      .eq("organisation_id", org)
      .in(
        "contract_right_id",
        rights.map((r) => r.id)
      ),
    supabase.from("allocations").select("id, contract_right_id, total, label, kind, season").eq("organisation_id", org).in(
      "contract_right_id",
      rights.map((r) => r.id)
    ),
  ])

  type Existing = { id: string; contract_right_id: string; fixture_id: string | null; due_date: string; status: string; title: string; placement: string | null; requires_asset: boolean; source: string; proof: { id: string }[] }
  const existing = (existingData ?? []) as Existing[]
  const fixturesInRange = (fixtures ?? []).map((f) => ({ ...f, day: londonDay(f.kickoff, tz) }))
  const inserts: Record<string, unknown>[] = []
  const deletes: string[] = []
  const updates: { id: string; values: Record<string, unknown> }[] = []
  const season = seasonOf(contract.starts_on).label.replace(" season", "")

  for (const right of rights) {
    if (right.kind === "allocation") {
      const values = {
        label: right.title,
        total: right.quantity,
        kind: right.allocation_kind ?? "tickets",
        season,
      }
      const found = (allocs ?? []).find((a) => a.contract_right_id === right.id)
      if (!found) {
        await supabase.from("allocations").insert({ organisation_id: org, partner_id: contract.partner_id, contract_right_id: right.id, ...values })
        result.allocations++
      } else if (found.total !== values.total || found.label !== values.label || found.kind !== values.kind || found.season !== values.season) {
        await supabase.from("allocations").update(values).eq("id", found.id)
        result.allocations++
      }
      continue
    }

    const desired: Desired[] = []
    if (right.cadence === "per_home_match" || right.cadence === "per_match") {
      for (const f of fixturesInRange) {
        if (right.cadence === "per_home_match" && !f.is_home) continue
        if (right.competition && (f.competition ?? "").trim().toLowerCase() !== right.competition.trim().toLowerCase()) continue
        desired.push({ key: `f:${f.id}`, fixture_id: f.id, due_date: f.day, count: right.quantity })
      }
    } else if (right.cadence === "per_month") {
      for (const due of monthEnds(from, contract.ends_on)) desired.push({ key: `d:${due}`, fixture_id: null, due_date: due, count: right.quantity })
    } else if (right.cadence === "per_season") {
      desired.push({ key: `d:${contract.ends_on}`, fixture_id: null, due_date: contract.ends_on, count: right.quantity })
    } else {
      const due = right.due_date ?? from
      if (due >= from) desired.push({ key: `d:${due}`, fixture_id: null, due_date: due, count: right.quantity })
    }

    const mine = existing.filter((o) => o.contract_right_id === right.id)
    const keyOf = (o: Existing) => (o.fixture_id ? `f:${o.fixture_id}` : `d:${o.due_date}`)
    const locked = (o: Existing) => o.status === "delivered" || o.proof.length > 0
    const fields = {
      title: right.title,
      placement: right.placement ?? "other",
      requires_asset: right.requires_asset,
      source: right.source,
    }

    for (const d of desired) {
      const have = mine.filter((o) => keyOf(o) === d.key)
      for (let i = have.length; i < d.count; i++) {
        inserts.push({
          organisation_id: org,
          partner_id: contract.partner_id,
          fixture_id: d.fixture_id,
          contract_right_id: right.id,
          due_date: d.due_date,
          status: "open",
          ...fields,
        })
      }
      // Too many now (quantity lowered): remove the extra ones that haven't been started.
      const extra = have.filter((o) => !locked(o)).slice(0, Math.max(0, have.length - d.count))
      deletes.push(...extra.map((o) => o.id))
      for (const o of have) {
        if (locked(o) || extra.includes(o)) continue
        const change: Record<string, unknown> = {}
        if (o.due_date !== d.due_date) change.due_date = d.due_date
        if (o.title !== fields.title) change.title = fields.title
        if ((o.placement ?? "other") !== fields.placement) change.placement = fields.placement
        if (o.requires_asset !== fields.requires_asset) change.requires_asset = fields.requires_asset
        if (o.source !== fields.source) change.source = fields.source
        if (Object.keys(change).length) updates.push({ id: o.id, values: change })
      }
    }
    // Matches dropped out of the contract (moved, deleted or changed competition).
    const wanted = new Set(desired.map((d) => d.key))
    deletes.push(...mine.filter((o) => !wanted.has(keyOf(o)) && !locked(o)).map((o) => o.id))
  }

  for (let i = 0; i < inserts.length; i += 500) {
    const { error } = await supabase.from("obligations").insert(inserts.slice(i, i + 500))
    if (error) throw new Error(error.message)
  }
  if (deletes.length) await supabase.from("obligations").delete().in("id", deletes).eq("organisation_id", org)
  for (const u of updates) await supabase.from("obligations").update(u.values).eq("id", u.id)

  result.created = inserts.length
  result.removed = deletes.length
  result.updated = updates.length
  return result
}

export async function syncOrgContracts(org: string) {
  const { data } = await createAdminClient().from("contracts").select("id").eq("organisation_id", org).eq("status", "active")
  const total: SyncResult = { created: 0, updated: 0, removed: 0, allocations: 0 }
  for (const c of data ?? []) {
    const r = await syncContract(org, c.id)
    total.created += r.created
    total.updated += r.updated
    total.removed += r.removed
    total.allocations += r.allocations
  }
  return total
}

export function describeSync(r: SyncResult) {
  const n = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`
  const parts = [
    r.created && `${n(r.created, "deliverable", "deliverables")} added`,
    r.updated && `${r.updated} updated`,
    r.removed && `${r.removed} removed`,
    r.allocations && `${n(r.allocations, "allocation", "allocations")} set`,
  ].filter(Boolean)
  return parts.length ? parts.join(", ") : "Everything was already up to date"
}

// What one right means in plain words, e.g. "2 × every home match (League)".
export function describeRight(r: Pick<Right, "kind" | "cadence" | "quantity" | "competition" | "due_date">) {
  if (r.kind === "allocation") return `${r.quantity} for the season`
  const base = CADENCE_LABELS[r.cadence].toLowerCase()
  return `${r.quantity > 1 ? `${r.quantity} × ` : ""}${base}${r.competition ? ` (${r.competition} only)` : ""}`
}
