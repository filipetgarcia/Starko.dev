import { describe, expect, it } from "vitest"

import { fillClause, sameWording } from "@/lib/clauses"
import { addYears, rightsFromLines } from "@/lib/contract-from-proposal"
import { normCategory } from "@/lib/exclusivity"
import { freeOf, unitLabel, type ItemPicture } from "@/lib/inventory"
import { buildSchedule, paymentState } from "@/lib/payments"
import { totals } from "@/lib/proposals"
import { SPORTS, terms } from "@/lib/sport"

const line = (over: Partial<Parameters<typeof rightsFromLines>[0][number]>) => ({
  inventory_item_id: null,
  description: "Thing",
  placement: null,
  quantity: 1,
  times: 1,
  unit_price: 100,
  ...over,
})

describe("proposal lines to contract rights", () => {
  it("inventory media becomes a per-match deliverable that uses inventory", () => {
    const [r] = rightsFromLines([line({ inventory_item_id: "led", description: "LED slot", placement: "led", quantity: 2, times: 19, unit_price: 500 })], 10)
    expect(r).toMatchObject({ kind: "deliverable", title: "2 × LED slot", cadence: "per_home_match", units: 2, inventory_item_id: "led", requires_asset: true, unit_value: 900 })
  })
  it("hospitality from inventory becomes an allocation of all the uses", () => {
    const [r] = rightsFromLines([line({ inventory_item_id: "box", description: "Executive box", placement: "hospitality", quantity: 1, times: 5 })], 0)
    expect(r).toMatchObject({ kind: "allocation", allocation_kind: "hospitality", quantity: 5, placement: "hospitality" })
  })
  it("tickets and parking become allocations by their words", () => {
    const [t, p] = rightsFromLines([line({ description: "Matchday tickets", quantity: 4, times: 19 }), line({ description: "Car parking" })], 0)
    expect(t).toMatchObject({ kind: "allocation", allocation_kind: "tickets", quantity: 76 })
    expect(p).toMatchObject({ kind: "allocation", allocation_kind: "parking" })
  })
  it("allocations are capped at 1,000", () => {
    expect(rightsFromLines([line({ description: "Tickets", quantity: 100, times: 19 })], 0)[0].quantity).toBe(1000)
  })
  it("anything else is a one-off deliverable with no artwork needed", () => {
    const [r] = rightsFromLines([line({ description: "Player appearance" })], 0)
    expect(r).toMatchObject({ kind: "deliverable", cadence: "per_season", placement: "other", requires_asset: false, position: 0 })
  })
  it("contracts end the day before the anniversary", () => {
    expect(addYears("2027-07-01", 1)).toBe("2028-06-30")
    expect(addYears("2027-07-01", 3)).toBe("2030-06-30")
    expect(addYears("2028-03-01", 1)).toBe("2029-02-28")
  })
})

describe("proposal totals", () => {
  it("applies the discount once per year and multiplies by years", () => {
    const lines = [line({ quantity: 2, times: 10, unit_price: 50 })] as never
    expect(totals(lines, 10, 3)).toEqual({ list: 1000, discount: 100, perYear: 900, total: 2700 })
  })
})

describe("payment schedules", () => {
  const contract = { starts_on: "2027-07-01", ends_on: "2028-06-30", annual_value: 10000 }
  it("quarterly instalments add up exactly", () => {
    const s = buildSchedule({ ...contract, annual_value: 10000.01 }, "quarter", "2027-07-01")
    expect(s.map((p) => p.due_date)).toEqual(["2027-07-01", "2027-10-01", "2028-01-01", "2028-04-01"])
    expect(Math.round(s.reduce((n, p) => n + p.amount, 0) * 100) / 100).toBe(10000.01)
  })
  it("monthly from the 31st keeps to the end of shorter months", () => {
    const s = buildSchedule(contract, "month", "2027-08-31")
    expect(s.slice(0, 3).map((p) => p.due_date)).toEqual(["2027-08-31", "2027-09-30", "2027-10-31"])
  })
  it("multi-year contracts are billed for every year", () => {
    const s = buildSchedule({ ...contract, ends_on: "2030-06-30" }, "annual", "2027-07-01")
    expect(s).toHaveLength(3)
    expect(s.reduce((n, p) => n + p.amount, 0)).toBe(30000)
  })
  it("one payment is the whole value", () => expect(buildSchedule(contract, "once", "2027-07-01")).toEqual([{ due_date: "2027-07-01", amount: 10000 }]))
  it("states", () => {
    expect(paymentState({ status: "paid", due_date: "2020-01-01" }, "2027-01-01")).toBe("paid")
    expect(paymentState({ status: "invoiced", due_date: "2026-12-31" }, "2027-01-01")).toBe("overdue")
    expect(paymentState({ status: "planned", due_date: "2027-01-20" }, "2027-01-01")).toBe("due_soon")
    expect(paymentState({ status: "planned", due_date: "2027-03-01" }, "2027-01-01")).toBe("later")
  })
})

describe("inventory and exclusivity", () => {
  it("free is capacity less the busiest match and what's pencilled in", () => {
    expect(freeOf({ capacity: 10, busiest: 6, held: 3 } as ItemPicture)).toBe(1)
  })
  it("unit labels go singular for one", () => {
    expect(unitLabel(1, "boxes")).toBe("box")
    expect(unitLabel(1, "slots")).toBe("slot")
    expect(unitLabel(2, "boxes")).toBe("boxes")
  })
  it("categories match regardless of case and spacing", () => {
    expect(normCategory("  Bakery ")).toBe(normCategory("bakery"))
    expect(normCategory("Financial   services")).toBe("financial services")
    expect(normCategory(null)).toBe("")
  })
})

describe("clauses", () => {
  it("whitespace isn't a change of wording", () => expect(sameWording("Pay within\n30 days.", "Pay within 30  days. ")).toBe(true))
  it("fills known fields and leaves unknown ones", () => {
    expect(fillClause("{partner} pays {fee} by {when}.", { partner: "Harbour Bank", fee: "£10,000" })).toBe("Harbour Bank pays £10,000 by {when}.")
  })
})

describe("sport wording", () => {
  it("every sport has every word", () => {
    for (const t of Object.values(SPORTS)) for (const v of Object.values(t)) expect(v).toBeTruthy()
  })
  it("unknown sports read as football", () => expect(terms("curling")).toBe(SPORTS.football))
})
