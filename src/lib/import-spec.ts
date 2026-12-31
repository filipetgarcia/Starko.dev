// What each spreadsheet import expects. Shared by the browser (column matching, templates)
// and the server (checking each row). Column names are matched loosely.

export type ImportKind = "partners" | "fixtures" | "obligations" | "allocations"

export type ImportField = {
  key: string
  label: string
  required?: boolean
  hint?: string
  aliases: string[]
}

export type ImportSpec = {
  kind: ImportKind
  title: string
  description: string
  fields: ImportField[]
  example: Record<string, string>[]
  updateOption?: string
}

export const IMPORT_SPECS: Record<ImportKind, ImportSpec> = {
  partners: {
    kind: "partners",
    title: "Partners",
    description: "One row per partner: name, tier, main contact and when the contract ends.",
    updateOption: "Update partners that already exist (matched by name)",
    fields: [
      { key: "name", label: "Partner", required: true, aliases: ["partner", "partner name", "name", "company", "sponsor", "brand", "account"] },
      { key: "tier", label: "Tier", aliases: ["tier", "level", "category", "partner tier", "package", "type"] },
      { key: "contact_name", label: "Contact name", aliases: ["contact", "contact name", "main contact", "key contact", "account manager contact"] },
      { key: "contact_email", label: "Contact email", aliases: ["email", "contact email", "e-mail", "email address"] },
      { key: "contract_end", label: "Contract ends", hint: "A date, e.g. 31/05/2027", aliases: ["contract end", "contract ends", "end date", "expiry", "expires", "term end", "renewal date"] },
    ],
    example: [
      { name: "Harbour Bank", tier: "Principal partner", contact_name: "Priya Shah", contact_email: "priya@harbourbank.example", contract_end: "31/05/2027" },
      { name: "Oakmill Bakery", tier: "Community partner", contact_name: "Lucy Fenn", contact_email: "lucy@oakmill.example", contract_end: "31/05/2027" },
    ],
  },
  fixtures: {
    kind: "fixtures",
    title: "Fixtures",
    description: "One row per match: opponent, date and kick-off time (your club's local time), competition and home or away. Re-import an updated list any time: new matches are added, and with the box ticked, moved ones are updated.",
    updateOption: "Move matches that have changed date or kick-off time (everything tied to them moves too)",
    fields: [
      { key: "opponent", label: "Opponent", required: true, aliases: ["opponent", "opposition", "vs", "versus", "against", "team", "match", "fixture"] },
      { key: "date", label: "Date", required: true, hint: "e.g. 23/01/2027", aliases: ["date", "match date", "fixture date", "day"] },
      { key: "time", label: "Kick-off", hint: "e.g. 15:00. Leave blank for 15:00", aliases: ["kick off", "kick-off", "kickoff", "ko", "time", "ko time"] },
      { key: "competition", label: "Competition", aliases: ["competition", "comp", "league", "tournament", "cup"] },
      { key: "venue", label: "Home or away", hint: "H/A, Home/Away. Blank means home", aliases: ["home or away", "home/away", "h/a", "venue", "ha", "home away"] },
    ],
    example: [
      { opponent: "Redbrook Rangers", date: "23/01/2027", time: "15:00", competition: "League", venue: "H" },
      { opponent: "Castlegate United", date: "30/01/2027", time: "19:45", competition: "Cup", venue: "A" },
    ],
  },
  obligations: {
    kind: "obligations",
    title: "Deliverables",
    description:
      "Contract and league deliverables. Each row is one thing to deliver: who for, what, where and when. Link to a match by its date.",
    fields: [
      { key: "partner", label: "Partner", hint: "Blank for league items with no partner", aliases: ["partner", "partner name", "sponsor", "brand", "company", "account"] },
      { key: "title", label: "Deliverable", required: true, aliases: ["deliverable", "asset", "item", "title", "description", "right", "benefit", "inventory", "what"] },
      { key: "placement", label: "Placement", hint: "LED, in-bowl, concourse, boards, ice/pitch, kit, naming, broadcast, social, hospitality, print or other", aliases: ["placement", "channel", "location", "where", "category", "type", "media"] },
      { key: "match_date", label: "Match date", hint: "Links it to that match in Fixtures", aliases: ["match date", "fixture date", "match", "fixture", "game date", "game"] },
      { key: "due_date", label: "Due date", hint: "Blank means the match date", aliases: ["due", "due date", "deadline", "date", "delivery date", "by"] },
      { key: "source", label: "Contract or league", hint: "Blank means contract", aliases: ["source", "contract or league", "origin", "obligation type"] },
      { key: "requires_asset", label: "Needs artwork", hint: "Yes or no. Blank means yes", aliases: ["needs artwork", "artwork", "requires artwork", "artwork needed", "asset needed", "creative needed", "creative"] },
      { key: "notes", label: "Notes", aliases: ["notes", "note", "comments", "comment", "details"] },
    ],
    example: [
      { partner: "Harbour Bank", title: "LED rotation, 2 × 30 seconds", placement: "LED", match_date: "23/01/2027", due_date: "", source: "Contract", requires_asset: "Yes", notes: "" },
      { partner: "Oakmill Bakery", title: "Matchday social post", placement: "Social", match_date: "23/01/2027", due_date: "22/01/2027", source: "Contract", requires_asset: "Yes", notes: "Tag @oakmill" },
    ],
  },
  allocations: {
    kind: "allocations",
    title: "Allocations",
    description: "Season entitlements per partner, such as matchday tickets, hospitality seats or parking spaces.",
    updateOption: "Update allocations that already exist (same partner, name and season)",
    fields: [
      { key: "partner", label: "Partner", required: true, aliases: ["partner", "partner name", "sponsor", "brand", "company", "account"] },
      { key: "label", label: "Allocation", required: true, aliases: ["allocation", "entitlement", "benefit", "item", "name", "description", "label"] },
      { key: "total", label: "Total for the season", required: true, aliases: ["total", "quantity", "qty", "number", "amount", "allocation total", "season total", "count"] },
      { key: "kind", label: "Type", hint: "Tickets, hospitality, parking, experience or other", aliases: ["type", "kind", "category"] },
      { key: "season", label: "Season", hint: "Blank means 2026/27", aliases: ["season", "year"] },
    ],
    example: [
      { partner: "Harbour Bank", label: "Matchday tickets", total: "40", kind: "Tickets", season: "2026/27" },
      { partner: "Harbour Bank", label: "Hospitality seats", total: "20", kind: "Hospitality", season: "2026/27" },
    ],
  },
}

export const MAX_IMPORT_ROWS = 2000

const normalise = (s: string) =>
  s
    .toLowerCase()
    .replace(/[_\-/.()]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()

// Pick the field each spreadsheet column most likely holds. Returns field key per column (or "").
export function guessMapping(headers: string[], spec: ImportSpec): string[] {
  const taken = new Set<string>()
  const result = headers.map(() => "")
  // Exact matches first, then "contains" matches, so "Contact email" beats "Contact".
  for (const pass of ["exact", "contains"] as const) {
    headers.forEach((h, i) => {
      if (result[i]) return
      const n = normalise(h)
      if (!n) return
      const field = spec.fields.find(
        (f) =>
          !taken.has(f.key) &&
          [f.label, ...f.aliases].some((a) => {
            const na = normalise(a)
            return pass === "exact" ? n === na : na.length > 2 && (n.includes(na) || na.includes(n))
          })
      )
      if (field) {
        result[i] = field.key
        taken.add(field.key)
      }
    })
  }
  return result
}

export function templateCsv(spec: ImportSpec) {
  const esc = (v: string) => (/[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v)
  const lines = [spec.fields.map((f) => f.label), ...spec.example.map((row) => spec.fields.map((f) => row[f.key] ?? ""))]
  return lines.map((l) => l.map(esc).join(",")).join("\r\n")
}

// A small CSV reader: handles quotes, commas and new lines inside quotes.
export function parseCsv(text: string): string[][] {
  const rows: string[][] = []
  let row: string[] = []
  let cell = ""
  let quoted = false
  const src = text.replace(/^\uFEFF/, "")
  const first = src.split("\n")[0]
  const count = (ch: string) => first.split(ch).length - 1
  // Cells copied from Excel are separated by tabs; European CSVs often use semicolons.
  const delimiter = count("\t") ? "\t" : count(";") > count(",") ? ";" : ","
  for (let i = 0; i < src.length; i++) {
    const c = src[i]
    if (quoted) {
      if (c === '"' && src[i + 1] === '"') {
        cell += '"'
        i++
      } else if (c === '"') quoted = false
      else cell += c
    } else if (c === '"') quoted = true
    else if (c === delimiter) {
      row.push(cell)
      cell = ""
    } else if (c === "\n" || c === "\r") {
      if (c === "\r" && src[i + 1] === "\n") i++
      row.push(cell)
      rows.push(row)
      row = []
      cell = ""
    } else cell += c
  }
  if (cell || row.length) {
    row.push(cell)
    rows.push(row)
  }
  return rows
}
