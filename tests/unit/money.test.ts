import { describe, expect, it } from "vitest"

import { asCurrency, parseMoney } from "@/lib/money"

describe("parseMoney", () => {
  it.each([
    ["£15,000", 15000],
    ["15 000 Kč", 15000],
    ["15.000,50 €", 15000.5],
    ["15k", 15000],
    ["1,234.56", 1234.56],
    ["250 kr", 250],
  ])("%s", (raw, want) => expect(parseMoney(raw)).toBe(want))
  it("is null when empty", () => expect(parseMoney("  ")).toBeNull())
  it("is NaN when there are no digits to read", () => expect(parseMoney("£.")).toBeNaN())
})

it("unknown currencies fall back to GBP", () => {
  expect(asCurrency("CZK")).toBe("CZK")
  expect(asCurrency("XYZ")).toBe("GBP")
  expect(asCurrency(null)).toBe("GBP")
})
