// The club's time zone. Pages set it once per request (in getWorkspace and the partner hub);
// date helpers read it, so every date on the page shows in the club's local time.
// Server actions pass the zone explicitly instead, because this per-request store only lives during a page render.

import { cache } from "react"

export const DEFAULT_TZ = "Europe/London"

export const TIMEZONES: [string, string][] = [
  ["Europe/London", "UK and Ireland (London)"],
  ["Europe/Lisbon", "Portugal (Lisbon)"],
  ["Europe/Madrid", "Spain (Madrid)"],
  ["Europe/Paris", "France (Paris)"],
  ["Europe/Brussels", "Belgium (Brussels)"],
  ["Europe/Amsterdam", "Netherlands (Amsterdam)"],
  ["Europe/Berlin", "Germany (Berlin)"],
  ["Europe/Zurich", "Switzerland (Zurich)"],
  ["Europe/Rome", "Italy (Rome)"],
  ["Europe/Vienna", "Austria (Vienna)"],
  ["Europe/Prague", "Czechia (Prague)"],
  ["Europe/Bratislava", "Slovakia (Bratislava)"],
  ["Europe/Warsaw", "Poland (Warsaw)"],
  ["Europe/Budapest", "Hungary (Budapest)"],
  ["Europe/Copenhagen", "Denmark (Copenhagen)"],
  ["Europe/Stockholm", "Sweden (Stockholm)"],
  ["Europe/Oslo", "Norway (Oslo)"],
  ["Europe/Helsinki", "Finland (Helsinki)"],
  ["Europe/Athens", "Greece (Athens)"],
  ["America/New_York", "US Eastern (New York)"],
  ["America/Chicago", "US Central (Chicago)"],
  ["America/Los_Angeles", "US Pacific (Los Angeles)"],
]

export const isTimezone = (tz: string) => TIMEZONES.some(([z]) => z === tz)

const store = cache(() => ({ tz: DEFAULT_TZ }))

export function setRequestTz(tz: string | null | undefined) {
  try {
    store().tz = tz && isTimezone(tz) ? tz : DEFAULT_TZ
  } catch {
    // Outside a request: nothing to set.
  }
}

export function requestTz() {
  try {
    return store().tz
  } catch {
    return DEFAULT_TZ
  }
}

// The calendar day ("2027-01-23") of an instant, in a zone.
export const dayIn = (iso: string, tz: string = requestTz()) => new Intl.DateTimeFormat("en-CA", { timeZone: tz }).format(new Date(iso))
