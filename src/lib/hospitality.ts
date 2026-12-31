// Hospitality and ticket guest lists: partners name their guests in their hub before a cutoff,
// the club sees one list per match, and checks people in on the day.

import { createAdminClient } from "@/lib/supabase/admin"

export type Guest = {
  id: string
  request_id: string
  name: string
  email: string | null
  company: string | null
  dietary: string | null
  note: string | null
  added_by: "partner" | "club"
  checked_in_at: string | null
}

export type GuestGroup = {
  requestId: string
  partnerId: string
  partnerName: string
  contactName: string | null
  contactEmail: string | null
  label: string
  kind: string
  quantity: number
  // Places to name: a box of 12 booked once is 12 places.
  places: number
  status: string
  guests: Guest[]
}

export const GUEST_COLUMNS = "id, request_id, name, email, company, dietary, note, added_by, checked_in_at"

// Which matches the hospitality page shows: the last two weeks onwards, and which one counts as "current"
// (today's match stays current until a few hours after the start).
export function matchWindow() {
  const now = Date.now()
  return {
    now: new Date(now).toISOString(),
    since: new Date(now - 14 * 86_400_000).toISOString(),
    currentFrom: new Date(now - 5 * 3_600_000).toISOString(),
  }
}

// When partners can no longer change names for a match.
export function cutoffFor(kickoff: string, hours: number) {
  return new Date(new Date(kickoff).getTime() - hours * 3_600_000)
}

export async function getGuestList(org: string, fixtureId: string) {
  const supabase = createAdminClient()
  const [{ data: requests }, { data: guests }] = await Promise.all([
    supabase
      .from("allocation_requests")
      .select("id, partner_id, quantity, status, allocations(label, kind, guests_per_unit), partners(name, contact_name, contact_email)")
      .eq("organisation_id", org)
      .eq("fixture_id", fixtureId)
      .neq("status", "declined")
      .order("created_at"),
    supabase.from("guests").select(GUEST_COLUMNS).eq("organisation_id", org).eq("fixture_id", fixtureId).order("created_at"),
  ])
  type Row = {
    id: string
    partner_id: string
    quantity: number
    status: string
    allocations: { label: string; kind: string; guests_per_unit: number } | null
    partners: { name: string; contact_name: string | null; contact_email: string | null } | null
  }
  const groups: GuestGroup[] = ((requests ?? []) as unknown as Row[]).map((r) => ({
    requestId: r.id,
    partnerId: r.partner_id,
    partnerName: r.partners?.name ?? "Partner",
    contactName: r.partners?.contact_name ?? null,
    contactEmail: r.partners?.contact_email ?? null,
    label: r.allocations?.label ?? "Tickets",
    kind: r.allocations?.kind ?? "tickets",
    quantity: r.quantity,
    places: r.quantity * (r.allocations?.guests_per_unit ?? 1),
    status: r.status,
    guests: ((guests ?? []) as Guest[]).filter((g) => g.request_id === r.id),
  }))
  groups.sort((a, b) => a.partnerName.localeCompare(b.partnerName))
  const all = groups.flatMap((g) => g.guests)
  const seats = groups.reduce((n, g) => n + g.places, 0)
  const dietary = new Map<string, number>()
  for (const g of all) {
    const d = g.dietary?.trim()
    if (d) dietary.set(d.toLowerCase(), (dietary.get(d.toLowerCase()) ?? 0) + 1)
  }
  return {
    groups,
    seats,
    named: all.length,
    checkedIn: all.filter((g) => g.checked_in_at).length,
    dietary: [...dietary.entries()].sort((a, b) => b[1] - a[1]),
  }
}

// Partner side: their requests for upcoming matches, with the names they've given.
export async function getPartnerGuestRequests(org: string, partnerId: string) {
  const supabase = createAdminClient()
  const { data } = await supabase
    .from("allocation_requests")
    .select("id, quantity, status, allocations(label, kind, guests_per_unit), fixtures!inner(id, opponent, kickoff), guests(" + GUEST_COLUMNS + ")")
    .eq("organisation_id", org)
    .eq("partner_id", partnerId)
    .neq("status", "declined")
    .gte("fixtures.kickoff", new Date(Date.now() - 6 * 3_600_000).toISOString())
  type Row = {
    id: string
    quantity: number
    status: string
    allocations: { label: string; kind: string; guests_per_unit: number } | null
    fixtures: { id: string; opponent: string; kickoff: string }
    guests: Guest[]
  }
  return ((data ?? []) as unknown as Row[])
    .map((r) => ({ ...r, places: r.quantity * (r.allocations?.guests_per_unit ?? 1) }))
    .sort((a, b) => a.fixtures.kickoff.localeCompare(b.fixtures.kickoff))
}

// "Jane Smith, vegetarian" per line → names and dietary notes. Used for quick pasting.
export function parseGuestLines(text: string) {
  return text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean)
    .map((l) => {
      const [name, ...rest] = l.split(/[,;\t]/)
      const extra = rest.join(", ").trim()
      const email = extra.match(/[^\s@,]+@[^\s@,]+\.[^\s@,]+/)?.[0] ?? null
      const dietary = extra.replace(email ?? "", "").replace(/^[,\s]+|[,\s]+$/g, "") || null
      return { name: name.trim().slice(0, 120), email: email?.toLowerCase() ?? null, dietary: dietary?.slice(0, 120) ?? null }
    })
    .filter((g) => g.name.length > 1)
}
