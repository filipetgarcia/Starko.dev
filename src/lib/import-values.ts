// Reading the loose values people type into spreadsheets. UK date order (day first).

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"]

const pad = (n: number) => String(n).padStart(2, "0")

function valid(y: number, m: number, d: number) {
  if (y < 100) y += 2000
  const date = new Date(Date.UTC(y, m - 1, d))
  if (date.getUTCFullYear() !== y || date.getUTCMonth() !== m - 1 || date.getUTCDate() !== d) return null
  if (y < 2000 || y > 2100) return null
  return `${y}-${pad(m)}-${pad(d)}`
}

// Returns YYYY-MM-DD, or null if it isn't a date. Accepts 2027-01-23, 23/01/2027, 23-1-27, 23 Jan 2027,
// "Sat 23 January 2027", and an Excel serial number (e.g. 46410).
export function parseDate(raw: string): string | null {
  const v = raw.trim()
  if (!v) return null
  let m = v.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/)
  if (m) return valid(+m[1], +m[2], +m[3])
  m = v.match(/^(\d{1,2})[/.\-](\d{1,2})[/.\-](\d{2,4})/)
  if (m) return valid(+m[3], +m[2], +m[1])
  m = v.match(/(\d{1,2})(?:st|nd|rd|th)?\s+([a-z]{3,9})\.?,?\s+(\d{2,4})/i)
  if (m) {
    const month = MONTHS.indexOf(m[2].slice(0, 3).toLowerCase())
    if (month >= 0) return valid(+m[3], month + 1, +m[1])
  }
  if (/^\d{5}(\.\d+)?$/.test(v)) {
    const d = new Date(Date.UTC(1899, 11, 30) + Math.floor(+v) * 86_400_000)
    return valid(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate())
  }
  return null
}

// Returns HH:mm, or null. Accepts 15:00, 3pm, 7.45pm, 1945, and a time after a date ("23/01/2027 15:00").
export function parseTime(raw: string): string | null {
  const v = raw.trim().toLowerCase()
  if (!v) return null
  let m = v.match(/^(\d{2})(\d{2})$/) ?? v.match(/(\d{1,2})[:.](\d{2})(?::\d{2})?\s*(am|pm)?$/)
  if (!m) {
    const ap = v.match(/(\d{1,2})\s*(am|pm)$/)
    if (ap) m = [ap[0], ap[1], "", ap[2]] as unknown as RegExpMatchArray
  }
  if (!m) return null
  let h = +m[1]
  const min = m[2] ? +m[2] : 0
  if (m[3] === "pm" && h < 12) h += 12
  if (m[3] === "am" && h === 12) h = 0
  if (h > 23 || min > 59) return null
  return `${pad(h)}:${pad(min)}`
}

export function parseBool(raw: string, fallback: boolean): boolean | null {
  const v = raw.trim().toLowerCase()
  if (!v) return fallback
  if (["y", "yes", "true", "1", "x", "✓", "needed", "required"].includes(v)) return true
  if (["n", "no", "false", "0", "-", "not needed", "none", "n/a", "na"].includes(v)) return false
  return null
}

export function parseInt0(raw: string): number | null {
  const v = raw.trim().replace(/,/g, "")
  if (!/^\d+(\.0+)?$/.test(v)) return null
  const n = Math.round(+v)
  return n <= 100_000 ? n : null
}

export function parseEmail(raw: string): string | null | false {
  const v = raw.trim().toLowerCase()
  if (!v) return null
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v) ? v.slice(0, 200) : false
}

const PLACEMENT_WORDS: [string, string[]][] = [
  ["surface", ["in-ice", "in ice", "ice logo", "ice surface", "on ice", "centre circle", "pitch logo", "court logo", "floor logo"]],
  ["boards", ["dasher", "rink board", "static board", "banner", "perimeter static"]],
  ["kit", ["kit", "shirt", "jersey", "helmet", "sleeve", "shorts", "dres"]],
  ["naming", ["naming", "title partner", "stand name", "arena name"]],
  ["broadcast", ["broadcast", "stream", "tv spot", "replay", "highlights"]],
  ["led", ["led", "pitchside", "perimeter", "boards", "advertising boards", "digital boards"]],
  ["in_bowl", ["in bowl", "in-bowl", "inbowl", "big screen", "scoreboard", "screen", "jumbotron"]],
  ["concourse", ["concourse", "tv", "screens concourse", "kiosk"]],
  ["social", ["social", "instagram", "x", "twitter", "facebook", "tiktok", "linkedin", "digital", "web", "email", "newsletter"]],
  ["hospitality", ["hospitality", "box", "lounge", "suite"]],
  ["print", ["print", "programme", "program", "poster", "flyer", "magazine"]],
]

export function parsePlacement(raw: string) {
  const v = raw.trim().toLowerCase()
  if (!v) return "other"
  for (const [key, words] of PLACEMENT_WORDS) if (words.some((w) => v === w || v.includes(w))) return key
  return "other"
}

export function parseAllocationKind(raw: string, label: string) {
  const v = `${raw} ${raw ? "" : label}`.toLowerCase()
  if (/hosp|box|lounge|suite|dining/.test(v)) return "hospitality"
  if (/park|car/.test(v)) return "parking"
  if (/experience|mascot|tour|meet|walk|signed/.test(v)) return "experience"
  if (/ticket|seat|admission/.test(v)) return "tickets"
  return raw.trim() ? "other" : "tickets"
}

export function parseVenue(raw: string): boolean | null {
  const v = raw.trim().toLowerCase()
  if (!v || ["h", "home", "yes", "y"].includes(v)) return true
  if (["a", "away", "no", "n"].includes(v)) return false
  return null
}

export const clean = (v: unknown, max = 300) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, max)
