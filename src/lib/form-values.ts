// Small helpers for reading and checking form fields in server actions.

import { requestTz } from "@/lib/tz"

export const str = (fd: FormData, key: string, max = 300) => String(fd.get(key) ?? "").trim().slice(0, max)

export const optStr = (fd: FormData, key: string, max = 300) => str(fd, key, max) || null

export function isoDate(fd: FormData, key: string) {
  const v = str(fd, key, 10)
  return /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v)) ? v : null
}

export function email(fd: FormData, key: string) {
  const v = str(fd, key, 200).toLowerCase()
  if (!v) return { ok: true as const, value: null }
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v) ? { ok: true as const, value: v } : { ok: false as const }
}

// A local date and time from a datetime-local input, in the club's time zone, stored as an instant.
// (Named "uk" from before clubs could pick a zone; the zone defaults to London.)
export function ukDateTime(fd: FormData, key: string, tz: string = requestTz()) {
  const v = str(fd, key, 16)
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(v)) return null
  return ukLocalToIso(v, tz)
}

// "2027-01-23T15:00" local time in a zone (summer time included) → an ISO instant.
export function ukLocalToIso(v: string, tz: string = requestTz()) {
  const asUtc = new Date(`${v}:00Z`)
  const offset = (at: Date) => new Date(at.toLocaleString("en-US", { timeZone: tz })).getTime() - new Date(at.toLocaleString("en-US", { timeZone: "UTC" })).getTime()
  // Two passes, so times near a clock change land on the right side of it.
  let instant = new Date(asUtc.getTime() - offset(asUtc))
  instant = new Date(asUtc.getTime() - offset(instant))
  return instant.toISOString()
}

// The value for a datetime-local input, shown in the club's time zone.
export function toUkInput(iso: string, tz: string = requestTz()) {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: tz,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).formatToParts(new Date(iso))
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "00"
  return `${get("year")}-${get("month")}-${get("day")}T${get("hour")}:${get("minute")}`
}
