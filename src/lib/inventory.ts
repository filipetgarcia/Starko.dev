// What's sold, what's pencilled in, and what's free, per inventory item.
// Sold: deliverables from active contracts, per upcoming home match.
// Pencilled in: lines in proposals that are out with a prospect (sent or opened and not expired),
// or accepted but not yet turned into a contract. Units are per match.

import { addDays, todayIso } from "@/lib/format"
import { createAdminClient } from "@/lib/supabase/admin"

export type Hold = {
  kind: "proposal" | "contract"
  proposalId: string
  title: string
  company: string
  status: string
  validUntil: string | null
  itemId: string
  units: number
  dealId: string
}

export type ItemPicture = {
  id: string
  name: string
  unit: string
  capacity: number
  sold: Map<string, { used: number; partners: Set<string> }> // fixture id → use
  busiest: number // most sold on any upcoming home match
  held: number // pencilled in, per match
  holds: Hold[]
}

const OPEN = ["sent", "viewed"]

export async function getInventoryPicture(org: string, opts: { fixtureLimit?: number; excludeProposalId?: string } = {}) {
  const supabase = createAdminClient()
  const today = todayIso()
  const [{ data: items }, { data: fixtures }, { data: proposals }] = await Promise.all([
    supabase.from("inventory_items").select("id, name, unit, capacity_per_match").eq("organisation_id", org).order("name"),
    supabase
      .from("fixtures")
      .select("id, opponent, kickoff, competition")
      .eq("organisation_id", org)
      .eq("is_home", true)
      .gte("kickoff", `${addDays(today, -1)}T00:00:00Z`)
      .order("kickoff")
      .limit(opts.fixtureLimit ?? 8),
    supabase
      .from("proposals")
      .select("id, title, status, valid_until, contract_id, deal_id, deals(partners(name), prospects(name))")
      .eq("organisation_id", org)
      .in("status", [...OPEN, "accepted"])
      .is("contract_id", null),
  ])
  // Draft contracts aren't generating deliverables yet, but the inventory is promised.
  const { data: drafts } = await supabase
    .from("contract_rights")
    .select("inventory_item_id, units, quantity, contracts!inner(id, title, status, partners(name))")
    .eq("organisation_id", org)
    .eq("contracts.status", "draft")
    .eq("kind", "deliverable")
    .not("inventory_item_id", "is", null)

  const live = (proposals ?? []).filter(
    (p) => p.id !== opts.excludeProposalId && (p.status === "accepted" || !p.valid_until || p.valid_until >= today)
  )
  const fixtureIds = (fixtures ?? []).map((f) => f.id)
  const [{ data: uses }, { data: lines }] = await Promise.all([
    fixtureIds.length && items?.length
      ? supabase
          .from("obligations")
          .select("fixture_id, partners(name), contract_rights!inner(inventory_item_id, units)")
          .eq("organisation_id", org)
          .in("fixture_id", fixtureIds)
          .not("contract_rights.inventory_item_id", "is", null)
      : Promise.resolve({ data: [] as never[] }),
    live.length
      ? supabase
          .from("proposal_lines")
          .select("proposal_id, inventory_item_id, quantity")
          .in("proposal_id", live.map((p) => p.id))
          .not("inventory_item_id", "is", null)
      : Promise.resolve({ data: [] as { proposal_id: string; inventory_item_id: string; quantity: number }[] }),
  ])

  const pictures = new Map<string, ItemPicture>()
  for (const i of items ?? [])
    pictures.set(i.id, { id: i.id, name: i.name, unit: i.unit, capacity: i.capacity_per_match, sold: new Map(), busiest: 0, held: 0, holds: [] })

  for (const u of (uses ?? []) as { fixture_id: string; partners: unknown; contract_rights: unknown }[]) {
    const right = u.contract_rights as { inventory_item_id: string; units: number | null }
    const pic = pictures.get(right.inventory_item_id)
    if (!pic) continue
    const cell = pic.sold.get(u.fixture_id) ?? { used: 0, partners: new Set<string>() }
    cell.used += right.units ?? 1
    const name = (u.partners as { name: string } | null)?.name
    if (name) cell.partners.add(name)
    pic.sold.set(u.fixture_id, cell)
  }
  for (const pic of pictures.values()) pic.busiest = Math.max(0, ...[...pic.sold.values()].map((c) => c.used))

  const byId = new Map(live.map((p) => [p.id, p]))
  for (const l of lines ?? []) {
    const pic = pictures.get(l.inventory_item_id!)
    const p = byId.get(l.proposal_id)
    if (!pic || !p) continue
    const deal = p.deals as unknown as { partners: { name: string } | null; prospects: { name: string } | null } | null
    pic.held += l.quantity
    pic.holds.push({
      kind: "proposal",
      proposalId: p.id,
      title: p.title,
      company: deal?.partners?.name ?? deal?.prospects?.name ?? "Prospect",
      status: p.status,
      validUntil: p.valid_until,
      itemId: pic.id,
      units: l.quantity,
      dealId: p.deal_id,
    })
  }

  for (const r of drafts ?? []) {
    const pic = pictures.get(r.inventory_item_id!)
    if (!pic) continue
    const k = r.contracts as unknown as { id: string; title: string; partners: { name: string } | null }
    const units = (r.units ?? 1) * (r.quantity ?? 1)
    pic.held += units
    pic.holds.push({ kind: "contract", proposalId: k.id, title: k.title, company: k.partners?.name ?? "Partner", status: "draft", validUntil: null, itemId: pic.id, units, dealId: "" })
  }

  return { items: [...pictures.values()], fixtures: fixtures ?? [] }
}

// Free per match on the busiest upcoming home match, after what's sold and pencilled in.
export const freeOf = (p: ItemPicture) => p.capacity - p.busiest - p.held

// "1 boxes" → "1 box". Units are usually simple plurals (slots, boards, boxes, minutes).
export function unitLabel(n: number, unit: string) {
  if (n !== 1) return unit
  if (/xes$|ches$|shes$/.test(unit)) return unit.slice(0, -2)
  return unit.endsWith("s") ? unit.slice(0, -1) : unit
}
