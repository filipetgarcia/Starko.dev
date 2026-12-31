// How an accepted proposal's lines become a contract's rights. Kept free of the database so it can be tested.

import type { Line } from "@/lib/proposals"

const ALLOCATION_WORDS: [RegExp, string][] = [
  [/ticket|seat/i, "tickets"],
  [/hospitality|box|lounge|table|suite/i, "hospitality"],
  [/park/i, "parking"],
  [/experience|visit|mascot|meet|tour/i, "experience"],
]

// The day before the same date `years` later: a contract from 1 Jul 2027 for 1 year ends on 30 Jun 2028.
export function addYears(iso: string, years: number) {
  const d = new Date(`${iso}T00:00:00Z`)
  d.setUTCFullYear(d.getUTCFullYear() + years)
  d.setUTCDate(d.getUTCDate() - 1)
  return d.toISOString().slice(0, 10)
}

export type DraftRight = {
  kind: "deliverable" | "allocation"
  title: string
  cadence: "per_home_match" | "per_season"
  quantity: number
  placement: string | null
  requires_asset: boolean
  inventory_item_id?: string | null
  units?: number
  allocation_kind?: string
  unit_value: number
  position: number
}

type LineIn = Pick<Line, "inventory_item_id" | "description" | "placement" | "quantity" | "times" | "unit_price">

export function rightsFromLines(lines: LineIn[], discountPct: number): DraftRight[] {
  const factor = 1 - Number(discountPct) / 100
  return lines.map((l, i) => {
    const each = Math.round(Number(l.unit_price) * factor * 100) / 100
    // Hospitality from inventory (boxes, tables) is used on matches the partner picks, so it becomes an allocation.
    if (l.inventory_item_id && l.placement !== "hospitality") {
      return {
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
}
