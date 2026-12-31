// Valuation: a simple, explainable estimate of what a partnership delivered, from the club's own rate card.
// Each delivered item is worth its rate; each ticket or hospitality place used is worth its rate.
// It's an estimate for conversations, not an audited media value, and the pages say so.

import { daysBetween } from "@/lib/format"
import { createAdminClient } from "@/lib/supabase/admin"

export const PLACEMENT_RATE_KEYS: [string, string][] = [
  ["placement:led", "LED boards, per delivery"],
  ["placement:in_bowl", "In-bowl screen, per delivery"],
  ["placement:concourse", "Concourse screens, per delivery"],
  ["placement:boards", "Perimeter / dasher boards, per match"],
  ["placement:surface", "Ice or pitch logo, per match"],
  ["placement:kit", "Kit and shirt, per match"],
  ["placement:naming", "Naming rights, per match"],
  ["placement:broadcast", "Broadcast spot, per delivery"],
  ["placement:social", "Social post"],
  ["placement:hospitality", "Hospitality branding, per delivery"],
  ["placement:print", "Print, per item"],
  ["placement:other", "Anything else, per delivery"],
]
export const ALLOCATION_RATE_KEYS: [string, string][] = [
  ["allocation:tickets", "Match ticket, each"],
  ["allocation:hospitality", "Hospitality, per guest place"],
  ["allocation:parking", "Parking pass, each"],
  ["allocation:experience", "Experience (player visit etc.), each"],
  ["allocation:other", "Other benefit, each"],
]

export async function getRates(org: string) {
  const { data } = await createAdminClient().from("value_rates").select("key, unit_value").eq("organisation_id", org)
  return new Map((data ?? []).map((r) => [r.key, Number(r.unit_value)]))
}

export type ValueSummary = {
  total: number
  deliverablesValue: number
  benefitsValue: number
  delivered: number
  unpriced: number
  byPlacement: { key: string; value: number; count: number }[]
  fee: number | null
  ratio: number | null
}

// Value delivered to one partner (or all, keyed by partner) between two dates.
export async function getValueDelivered(org: string, period: { from: string; to: string }, partnerId?: string) {
  const supabase = createAdminClient()
  const only = partnerId ? { partner_id: partnerId } : {}
  const [rates, obligationsRes, requestsRes, contractsRes] = await Promise.all([
    getRates(org),
    supabase
      .from("obligations")
      .select("partner_id, placement, status, due_date, contract_rights(unit_value, units, inventory_items(rate))")
      .eq("organisation_id", org)
      .eq("status", "delivered")
      .gte("due_date", period.from)
      .lte("due_date", period.to)
      .not("partner_id", "is", null)
      .match(only),
    supabase
      .from("allocation_requests")
      .select("partner_id, quantity, created_at, allocations(kind, guests_per_unit), fixtures(kickoff)")
      .eq("organisation_id", org)
      .eq("status", "confirmed")
      .match(only),
    supabase.from("contracts").select("partner_id, starts_on, ends_on, annual_value").eq("organisation_id", org).neq("status", "draft").match(only),
  ])

  type Ob = {
    partner_id: string
    placement: string | null
    contract_rights: { unit_value: number | null; units: number | null; inventory_items: { rate: number | null } | null } | null
  }
  type Req = { partner_id: string; quantity: number; created_at: string; allocations: { kind: string; guests_per_unit: number } | null; fixtures: { kickoff: string } | null }

  const out = new Map<string, ValueSummary>()
  const get = (id: string) => {
    let v = out.get(id)
    if (!v) {
      v = { total: 0, deliverablesValue: 0, benefitsValue: 0, delivered: 0, unpriced: 0, byPlacement: [], fee: null, ratio: null }
      out.set(id, v)
    }
    return v
  }
  const placementTotals = new Map<string, Map<string, { value: number; count: number }>>()

  for (const o of (obligationsRes.data ?? []) as unknown as Ob[]) {
    const v = get(o.partner_id)
    v.delivered++
    const right = o.contract_rights
    // Most specific price wins: the contract's own price, then the inventory rate, then the placement rate.
    const value =
      right?.unit_value != null
        ? Number(right.unit_value)
        : right?.inventory_items?.rate != null
          ? Number(right.inventory_items.rate) * (right.units ?? 1)
          : rates.get(`placement:${o.placement ?? "other"}`)
    if (value == null) {
      v.unpriced++
      continue
    }
    v.deliverablesValue += value
    const key = o.placement ?? "other"
    const m = placementTotals.get(o.partner_id) ?? new Map()
    const cur = m.get(key) ?? { value: 0, count: 0 }
    m.set(key, { value: cur.value + value, count: cur.count + 1 })
    placementTotals.set(o.partner_id, m)
  }

  for (const r of (requestsRes.data ?? []) as unknown as Req[]) {
    const when = (r.fixtures?.kickoff ?? r.created_at).slice(0, 10)
    if (when < period.from || when > period.to) continue
    const rate = rates.get(`allocation:${r.allocations?.kind ?? "other"}`)
    if (rate == null) continue
    // A box for 12 booked once is 12 places.
    get(r.partner_id).benefitsValue += rate * r.quantity * (r.allocations?.guests_per_unit ?? 1)
  }

  // The fee for the same period: each contract's yearly value, pro rata for the days that overlap.
  for (const c of contractsRes.data ?? []) {
    if (c.annual_value == null) continue
    const from = c.starts_on > period.from ? c.starts_on : period.from
    const to = c.ends_on < period.to ? c.ends_on : period.to
    if (to < from) continue
    const v = get(c.partner_id)
    v.fee = (v.fee ?? 0) + (Number(c.annual_value) * (daysBetween(from, to) + 1)) / 365
  }

  for (const [id, v] of out) {
    v.total = v.deliverablesValue + v.benefitsValue
    v.ratio = v.fee && v.total ? v.total / v.fee : null
    v.byPlacement = [...(placementTotals.get(id) ?? new Map()).entries()]
      .map(([key, x]) => ({ key, ...x }))
      .sort((a, b) => b.value - a.value)
  }
  return out
}

export const hasRates = async (org: string) => {
  const [{ count: a }, { count: b }] = await Promise.all([
    createAdminClient().from("value_rates").select("id", { count: "exact", head: true }).eq("organisation_id", org),
    createAdminClient().from("inventory_items").select("id", { count: "exact", head: true }).eq("organisation_id", org).not("rate", "is", null),
  ])
  return (a ?? 0) + (b ?? 0) > 0
}
