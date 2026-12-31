import { requestLocale, requestTz } from "@/lib/tz"

// Dates show in the club's own time zone (set per request), the UK by default.

export const fmtDate = (d: string | Date) =>
  new Date(d).toLocaleDateString(requestLocale(), { day: "numeric", month: "short", timeZone: requestTz() })

export const fmtDay = (d: string | Date) =>
  new Date(d).toLocaleDateString(requestLocale(), { weekday: "short", day: "numeric", month: "short", timeZone: requestTz() })

export const fmtDateTime = (d: string | Date) =>
  new Date(d).toLocaleString(requestLocale(), { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: requestTz() })

export const todayIso = () => new Date().toISOString().slice(0, 10)

export const addDays = (iso: string, days: number) => {
  const d = new Date(`${iso}T12:00:00Z`)
  d.setUTCDate(d.getUTCDate() + days)
  return d.toISOString().slice(0, 10)
}

export const daysBetween = (fromIso: string, toIso: string) =>
  Math.round((new Date(`${toIso}T12:00:00Z`).getTime() - new Date(`${fromIso}T12:00:00Z`).getTime()) / 86_400_000)

export function relativeDue(iso: string) {
  const diff = daysBetween(todayIso(), iso)
  if (diff === 0) return "today"
  if (diff === 1) return "tomorrow"
  if (diff === -1) return "yesterday"
  return diff > 0 ? `in ${diff} days` : `${-diff} days ago`
}

export const initials = (name: string) =>
  name
    .split(" ")
    .map((w) => w[0])
    .slice(0, 2)
    .join("")
    .toUpperCase()

export const plural = (n: number, word: string, many = `${word}s`) => `${n} ${n === 1 ? word : many}`

// An instant some hours or days ago, as ISO. Kept here so pages don't read the clock while rendering.
export const hoursAgoIso = (hours: number) => new Date(Date.now() - hours * 3_600_000).toISOString()
