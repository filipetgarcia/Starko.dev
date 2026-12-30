// Small helpers for reading and checking form fields in server actions.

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

// A UK local date and time from a datetime-local input, stored as an instant.
export function ukDateTime(fd: FormData, key: string) {
  const v = str(fd, key, 16)
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(v)) return null
  return ukLocalToIso(v)
}

// "2027-01-23T15:00" in UK local time (GMT or BST) → an ISO instant.
export function ukLocalToIso(v: string) {
  // Work out the Europe/London offset for that moment (GMT or BST)
  const asUtc = new Date(`${v}:00Z`)
  const london = new Date(asUtc.toLocaleString("en-US", { timeZone: "Europe/London" }))
  const offsetMs = london.getTime() - new Date(asUtc.toLocaleString("en-US", { timeZone: "UTC" })).getTime()
  return new Date(asUtc.getTime() - offsetMs).toISOString()
}

// The value for a datetime-local input, shown in UK time.
export function toUkInput(iso: string) {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Europe/London",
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
