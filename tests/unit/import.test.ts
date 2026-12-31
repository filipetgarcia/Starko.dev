import { describe, expect, it } from "vitest"

import { guessMapping, IMPORT_SPECS, parseCsv, templateCsv } from "@/lib/import-spec"
import { parseAllocationKind, parseBool, parseDate, parseEmail, parseInt0, parsePlacement, parseTime, parseVenue } from "@/lib/import-values"

describe("parseDate (day first)", () => {
  it.each([
    ["2027-01-23", "2027-01-23"],
    ["23/01/2027", "2027-01-23"],
    ["23-1-27", "2027-01-23"],
    ["23.01.2027", "2027-01-23"],
    ["23 Jan 2027", "2027-01-23"],
    ["Sat 23rd January 2027", "2027-01-23"],
    ["46410", "2027-01-23"],
  ])("%s", (raw, want) => expect(parseDate(raw)).toBe(want))

  it.each(["", "31/02/2027", "13/13/2027", "hello", "01/01/1990"])("rejects %s", (raw) => expect(parseDate(raw)).toBeNull())
})

describe("parseTime", () => {
  it.each([
    ["15:00", "15:00"],
    ["3pm", "15:00"],
    ["7.45pm", "19:45"],
    ["1945", "19:45"],
    ["12am", "00:00"],
    ["23/01/2027 15:00", "15:00"],
  ])("%s", (raw, want) => expect(parseTime(raw)).toBe(want))
  it.each(["", "25:00", "noon"])("rejects %s", (raw) => expect(parseTime(raw)).toBeNull())
})

describe("small values", () => {
  it("booleans fall back when blank and reject nonsense", () => {
    expect(parseBool("", true)).toBe(true)
    expect(parseBool("Yes", false)).toBe(true)
    expect(parseBool("n/a", true)).toBe(false)
    expect(parseBool("maybe", true)).toBeNull()
  })
  it("whole numbers", () => {
    expect(parseInt0("1,200")).toBe(1200)
    expect(parseInt0("4.0")).toBe(4)
    expect(parseInt0("4.5")).toBeNull()
    expect(parseInt0("-3")).toBeNull()
    expect(parseInt0("200000")).toBeNull()
  })
  it("emails", () => {
    expect(parseEmail("")).toBeNull()
    expect(parseEmail(" Priya@Bank.Example ")).toBe("priya@bank.example")
    expect(parseEmail("not an email")).toBe(false)
  })
  it("placements", () => {
    expect(parsePlacement("Pitchside LED")).toBe("led")
    expect(parsePlacement("In-ice logo")).toBe("surface")
    expect(parsePlacement("Dasher boards")).toBe("boards")
    expect(parsePlacement("Matchday programme")).toBe("print")
    expect(parsePlacement("")).toBe("other")
  })
  it("allocation kinds", () => {
    expect(parseAllocationKind("", "Hospitality seats")).toBe("hospitality")
    expect(parseAllocationKind("", "Car park spaces")).toBe("parking")
    expect(parseAllocationKind("", "Matchday tickets")).toBe("tickets")
    expect(parseAllocationKind("Mascot", "")).toBe("experience")
    expect(parseAllocationKind("Something", "")).toBe("other")
  })
  it("home or away", () => {
    expect(parseVenue("")).toBe(true)
    expect(parseVenue("A")).toBe(false)
    expect(parseVenue("neutral")).toBeNull()
  })
})

describe("CSV", () => {
  it("handles quotes, commas and new lines inside quotes", () => {
    expect(parseCsv('Name,Notes\r\nHarbour Bank,"Says ""hi"", twice\nok"\r\n')).toEqual([
      ["Name", "Notes"],
      ["Harbour Bank", 'Says "hi", twice\nok'],
    ])
  })
  it("reads semicolons and tabs", () => {
    expect(parseCsv("a;b;c\n1;2;3")[1]).toEqual(["1", "2", "3"])
    expect(parseCsv("a\tb\n1\t2")[1]).toEqual(["1", "2"])
  })
  it("strips a byte order mark", () => expect(parseCsv("\uFEFFName\nX")[0]).toEqual(["Name"]))
  it("every template reads back with the right columns", () => {
    for (const spec of Object.values(IMPORT_SPECS)) {
      const rows = parseCsv(templateCsv(spec))
      expect(guessMapping(rows[0], spec)).toEqual(spec.fields.map((f) => f.key))
      expect(rows.length).toBe(spec.example.length + 1)
    }
  })
})

describe("guessMapping", () => {
  it("prefers exact names and doesn't use a field twice", () => {
    expect(guessMapping(["Sponsor", "Contact", "Contact email", "Expiry"], IMPORT_SPECS.partners)).toEqual(["name", "contact_name", "contact_email", "contract_end"])
  })
  it("leaves unknown columns unmatched", () => {
    expect(guessMapping(["Opposition", "Date", "Favourite colour"], IMPORT_SPECS.fixtures)).toEqual(["opponent", "date", ""])
  })
})
