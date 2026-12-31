"use server"

import { revalidatePath } from "next/cache"
import { after } from "next/server"

import { ukLocalToIso } from "@/lib/form-values"
import { IMPORT_SPECS, MAX_IMPORT_ROWS, type ImportKind } from "@/lib/import-spec"
import {
  clean,
  parseAllocationKind,
  parseBool,
  parseDate,
  parseEmail,
  parseInt0,
  parsePlacement,
  parseTime,
  parseVenue,
} from "@/lib/import-values"
import { syncOrgContracts } from "@/lib/contracts"
import { parseMoney } from "@/lib/money"
import { createAdminClient } from "@/lib/supabase/admin"
import { alertFixtureChange } from "@/lib/alerts"
import { rescheduleFixture } from "@/lib/fixture-changes"
import { dayIn } from "@/lib/tz"
import { getActionWorkspace } from "@/lib/workspace"

export type ImportInput = {
  kind: ImportKind
  fileName: string
  rows: Record<string, string>[]
  // Row numbers as they appear in the spreadsheet, for error messages.
  rowNumbers: number[]
  update: boolean
  createPartners: boolean
  commit: boolean
}

export type ImportResult = {
  ok: boolean
  message: string
  total: number
  ready: number
  skipped: number
  imported: number
  newPartners: string[]
  problems: { row: number; message: string }[]
}

type Admin = ReturnType<typeof createAdminClient>
const key = (s: string) => s.trim().toLowerCase().replace(/\s+/g, " ")


async function partnerIndex(supabase: Admin, org: string) {
  const { data } = await supabase.from("partners").select("id, name").eq("organisation_id", org)
  return new Map((data ?? []).map((p) => [key(p.name), p.id as string]))
}

export async function runImport(input: ImportInput): Promise<ImportResult> {
  const w = await getActionWorkspace()
  const tz = w.organisation?.timezone ?? "Europe/London"
  const org = w.organisation!.id
  const spec = IMPORT_SPECS[input.kind]
  const base: ImportResult = { ok: false, message: "", total: 0, ready: 0, skipped: 0, imported: 0, newPartners: [], problems: [] }
  if (!spec) return { ...base, message: "Choose what you're importing." }
  if (!Array.isArray(input.rows) || !input.rows.length) return { ...base, message: "There are no rows to import." }
  if (input.rows.length > MAX_IMPORT_ROWS) {
    return { ...base, message: `That's ${input.rows.length} rows. Split it into files of ${MAX_IMPORT_ROWS} or fewer.` }
  }

  const supabase = createAdminClient()
  const problems: ImportResult["problems"] = []
  const rowNo = (i: number) => input.rowNumbers?.[i] ?? i + 2
  const rows = input.rows.map((r) => {
    const out: Record<string, string> = {}
    for (const f of spec.fields) out[f.key] = clean(r?.[f.key], f.key === "notes" ? 1000 : 300)
    return out
  })
  const seen = new Set<string>()
  const skip = (i: number, message: string) => problems.push({ row: rowNo(i), message })

  // Partners referenced by name; optionally created on the fly.
  const partners = await partnerIndex(supabase, org)
  const toCreate = new Map<string, string>()
  const partnerFor = (i: number, name: string, required: boolean) => {
    if (!name) {
      if (required) skip(i, "No partner given.")
      return required ? undefined : null
    }
    const id = partners.get(key(name))
    if (id) return id
    if (input.createPartners) {
      toCreate.set(key(name), name)
      return `new:${key(name)}`
    }
    skip(i, `No partner called "${name}". Tick "Add partners that don't exist yet", or import partners first.`)
    return undefined
  }

  type Insert = Record<string, unknown>
  const inserts: Insert[] = []
  const updates: { id: string; values: Insert }[] = []
  // Fixtures whose date or kick-off changed: moved properly, so everything tied to them follows.
  const moves: { id: string; kickoff: string }[] = []

  if (input.kind === "partners") {
    rows.forEach((r, i) => {
      if (!r.name) return skip(i, "No partner name.")
      if (seen.has(key(r.name))) return skip(i, `"${r.name}" appears more than once in the file.`)
      seen.add(key(r.name))
      const em = parseEmail(r.contact_email)
      if (em === false) return skip(i, `"${r.contact_email}" isn't an email address.`)
      const end = r.contract_end ? parseDate(r.contract_end) : null
      if (r.contract_end && !end) return skip(i, `"${r.contract_end}" isn't a date we can read. Try 31/05/2027.`)
      const values: Insert = {
        name: r.name.slice(0, 120),
        tier: r.tier || null,
        contact_name: r.contact_name || null,
        contact_email: em,
        contract_end: end,
      }
      const existing = partners.get(key(r.name))
      if (existing) {
        if (!input.update) return skip(i, `"${r.name}" is already in Starko. Tick "Update" to change its details.`)
        // Only overwrite what the file actually fills in.
        const filled = Object.fromEntries(Object.entries(values).filter(([, v]) => v !== null && v !== ""))
        updates.push({ id: existing, values: filled })
      } else inserts.push(values)
    })
  }

  if (input.kind === "fixtures") {
    const { data: existing } = await supabase.from("fixtures").select("id, opponent, kickoff, is_home, competition").eq("organisation_id", org)
    const have = new Map((existing ?? []).map((f) => [`${key(f.opponent)}|${dayIn(f.kickoff, tz)}`, f]))
    const nowIso = new Date().toISOString()
    const claimed = new Set<string>()
    rows.forEach((r, i) => {
      if (!r.opponent) return skip(i, "No opponent.")
      const day = parseDate(r.date)
      if (!day) return skip(i, r.date ? `"${r.date}" isn't a date we can read. Try 23/01/2027.` : "No match date.")
      const time = (r.time ? parseTime(r.time) : null) ?? parseTime(r.date) ?? (r.time ? null : "15:00")
      if (!time) return skip(i, `"${r.time}" isn't a kick-off time we can read. Try 15:00.`)
      const home = parseVenue(r.venue)
      if (home === null) return skip(i, `"${r.venue}" should be H or A (home or away).`)
      const k = `${key(r.opponent)}|${day}`
      if (seen.has(k)) return skip(i, `${r.opponent} on that day appears more than once in the file.`)
      seen.add(k)
      const kickoff = ukLocalToIso(`${day}T${time}`, tz)
      // Same match, same day: nothing to do, or a new kick-off time.
      const sameDay = have.get(k)
      if (sameDay) {
        if (new Date(sameDay.kickoff).getTime() === new Date(kickoff).getTime()) return skip(i, `Already in Starko: ${r.opponent} on that day.`)
        if (!input.update) return skip(i, `${r.opponent} on that day is already in Starko at a different time. Tick "Move matches that have changed" to update it.`)
        claimed.add(sameDay.id)
        moves.push({ id: sameDay.id, kickoff })
        return
      }
      // The same fixture on a new date: same opponent, home or away, and competition, not played yet.
      const candidates = (existing ?? []).filter(
        (f) =>
          !claimed.has(f.id) &&
          f.kickoff >= nowIso &&
          key(f.opponent) === key(r.opponent) &&
          f.is_home === home &&
          key(f.competition ?? "") === key(r.competition || f.competition || "")
      )
      if (candidates.length === 1) {
        if (!input.update) return skip(i, `${r.opponent} is already in Starko on another date. Tick "Move matches that have changed" to move it.`)
        claimed.add(candidates[0].id)
        moves.push({ id: candidates[0].id, kickoff })
        return
      }
      inserts.push({
        opponent: r.opponent.slice(0, 120),
        competition: r.competition || null,
        kickoff,
        is_home: home,
      })
    })
  }

  if (input.kind === "obligations") {
    const [{ data: fixtures }, { data: existing }] = await Promise.all([
      supabase.from("fixtures").select("id, opponent, kickoff").eq("organisation_id", org),
      supabase.from("obligations").select("partner_id, title, due_date").eq("organisation_id", org),
    ])
    const fixturesByDay = new Map<string, { id: string; opponent: string }[]>()
    for (const f of fixtures ?? []) {
      const d = dayIn(f.kickoff, tz)
      fixturesByDay.set(d, [...(fixturesByDay.get(d) ?? []), { id: f.id, opponent: f.opponent }])
    }
    const have = new Set((existing ?? []).map((o) => `${o.partner_id ?? ""}|${key(o.title)}|${o.due_date}`))
    rows.forEach((r, i) => {
      if (!r.title) return skip(i, "No deliverable described.")
      const partnerId = partnerFor(i, r.partner, false)
      if (partnerId === undefined) return
      let fixtureId: string | null = null
      let matchDay: string | null = null
      if (r.match_date) {
        matchDay = parseDate(r.match_date)
        if (!matchDay) return skip(i, `"${r.match_date}" isn't a match date we can read.`)
        const options = fixturesByDay.get(matchDay) ?? []
        if (!options.length) return skip(i, `No match on ${r.match_date} in Fixtures. Add or import fixtures first.`)
        fixtureId = options[0].id
      }
      const due = r.due_date ? parseDate(r.due_date) : matchDay
      if (r.due_date && !due) return skip(i, `"${r.due_date}" isn't a due date we can read.`)
      if (!due) return skip(i, "Give a due date or a match date.")
      const needsArt = parseBool(r.requires_asset, true)
      if (needsArt === null) return skip(i, `"${r.requires_asset}" should be yes or no.`)
      const k = `${partnerId ?? ""}|${key(r.title)}|${due}`
      if (have.has(k) || seen.has(k)) return skip(i, "This deliverable is already in Starko for that date.")
      seen.add(k)
      inserts.push({
        partner_id: partnerId,
        fixture_id: fixtureId,
        title: r.title.slice(0, 200),
        placement: parsePlacement(r.placement),
        source: /league/i.test(r.source) ? "league" : "contract",
        requires_asset: needsArt,
        due_date: due,
        notes: r.notes || null,
      })
    })
  }

  if (input.kind === "allocations") {
    const { data: existing } = await supabase.from("allocations").select("id, partner_id, label, season").eq("organisation_id", org)
    const have = new Map((existing ?? []).map((a) => [`${a.partner_id}|${key(a.label)}|${a.season}`, a.id as string]))
    rows.forEach((r, i) => {
      const partnerId = partnerFor(i, r.partner, true)
      if (!partnerId) return
      if (!r.label) return skip(i, "No allocation name, e.g. Matchday tickets.")
      const total = parseInt0(r.total)
      if (total === null) return skip(i, `"${r.total}" isn't a whole number.`)
      const season = r.season || "2026/27"
      const k = `${partnerId}|${key(r.label)}|${season}`
      if (seen.has(k)) return skip(i, "This allocation appears more than once in the file.")
      seen.add(k)
      const values = { partner_id: partnerId, label: r.label.slice(0, 120), total, season, kind: parseAllocationKind(r.kind, r.label) }
      const existingId = have.get(k)
      if (existingId) {
        if (!input.update) return skip(i, "Already set up. Tick \"Update\" to change the total.")
        updates.push({ id: existingId, values: { total, kind: values.kind } })
      } else inserts.push(values)
    })
  }

  if (input.kind === "contracts") {
    const { data: existing } = await supabase.from("contracts").select("id, partner_id, title, starts_on").eq("organisation_id", org)
    const have = new Map((existing ?? []).map((c) => [`${c.partner_id}|${key(c.title)}|${c.starts_on}`, c.id as string]))
    const today = new Date().toISOString().slice(0, 10)
    rows.forEach((r, i) => {
      const partnerId = partnerFor(i, r.partner, true)
      if (!partnerId) return
      if (!r.title) return skip(i, "No contract name, e.g. Principal partnership 2026–28.")
      const starts = parseDate(r.starts_on)
      if (!starts) return skip(i, r.starts_on ? `"${r.starts_on}" isn't a start date we can read. Try 01/07/2026.` : "No start date.")
      const ends = parseDate(r.ends_on)
      if (!ends) return skip(i, r.ends_on ? `"${r.ends_on}" isn't an end date we can read. Try 30/06/2028.` : "No end date.")
      if (ends < starts) return skip(i, "The contract ends before it starts.")
      let fee: number | null = null
      if (r.annual_value) {
        const n = parseMoney(r.annual_value)
        if (n === null || Number.isNaN(n)) return skip(i, `"${r.annual_value}" isn't an amount we can read. Try 25000 or £25,000.`)
        fee = Math.round(n * 100) / 100
      }
      const st = r.status.toLowerCase()
      const status = !st ? (ends < today ? "ended" : "active") : /draft|pending|negotiat|unsigned/.test(st) ? "draft" : /end|expired|finished|closed|past/.test(st) ? "ended" : /active|live|signed|current|running/.test(st) ? "active" : null
      if (!status) return skip(i, `"${r.status}" should be active, draft or ended.`)
      const exclusive = parseBool(r.category_exclusive, false)
      if (exclusive === null) return skip(i, `"${r.category_exclusive}" should be yes or no.`)
      const signed = r.signed_on ? parseDate(r.signed_on) : null
      if (r.signed_on && !signed) return skip(i, `"${r.signed_on}" isn't a signing date we can read.`)
      const k = `${partnerId}|${key(r.title)}|${starts}`
      if (seen.has(k)) return skip(i, "This contract appears more than once in the file.")
      seen.add(k)
      const values: Insert = {
        partner_id: partnerId,
        title: r.title.slice(0, 160),
        starts_on: starts,
        ends_on: ends,
        annual_value: fee,
        status,
        category_exclusive: exclusive,
        signed_on: signed,
        // Deliverables start from today, so an imported contract doesn't fill up with past, overdue items.
        track_from: starts > today ? starts : today,
        notes: r.notes || null,
      }
      const existingId = have.get(k)
      if (existingId) {
        if (!input.update) return skip(i, "Already in Starko. Tick \"Update\" to change its details.")
        const { partner_id: _p, track_from: _t, ...rest } = values
        void _p
        void _t
        updates.push({ id: existingId, values: Object.fromEntries(Object.entries(rest).filter(([, v]) => v !== null && v !== "")) })
      } else inserts.push(values)
    })
  }

  if (input.kind === "inventory") {
    const { data: existing } = await supabase.from("inventory_items").select("id, name").eq("organisation_id", org)
    const have = new Map((existing ?? []).map((x) => [key(x.name), x.id as string]))
    rows.forEach((r, i) => {
      if (!r.name) return skip(i, "No item name, e.g. Pitchside LED slot.")
      if (seen.has(key(r.name))) return skip(i, `"${r.name}" appears more than once in the file.`)
      seen.add(key(r.name))
      const capacity = parseInt0(r.capacity_per_match)
      if (!capacity) return skip(i, r.capacity_per_match ? `"${r.capacity_per_match}" should be a whole number above 0.` : "Say how many are available per match.")
      let rate: number | null = null
      if (r.rate) {
        const n = parseMoney(r.rate)
        if (n === null || Number.isNaN(n)) return skip(i, `"${r.rate}" isn't an amount we can read. Try 350 or £350.`)
        rate = Math.round(n * 100) / 100
      }
      const values: Insert = {
        name: r.name.slice(0, 120),
        placement: parsePlacement(r.placement),
        capacity_per_match: capacity,
        unit: (r.unit || "slots").toLowerCase().slice(0, 30),
        rate,
        notes: r.notes || null,
      }
      const existingId = have.get(key(r.name))
      if (existingId) {
        if (!input.update) return skip(i, `"${r.name}" is already in your inventory. Tick "Update" to change it.`)
        updates.push({ id: existingId, values: Object.fromEntries(Object.entries(values).filter(([, v]) => v !== null && v !== "")) })
      } else inserts.push(values)
    })
  }

  const ready = inserts.length + updates.length + moves.length
  const result: ImportResult = {
    ok: true,
    message: "",
    total: rows.length,
    ready,
    skipped: rows.length - ready,
    imported: 0,
    newPartners: [...toCreate.values()],
    problems: problems.slice(0, 100),
  }
  if (!input.commit) {
    result.message = ready ? rows.length === 1 ? "The row is ready to import." : `${ready} of ${rows.length} rows ${ready === 1 ? "is" : "are"} ready to import.` : "Nothing here can be imported yet."
    return result
  }
  if (!ready) return { ...result, ok: false, message: "Nothing to import. Fix the rows listed below and try again." }

  // Create any partners the rows need, then point the rows at them.
  if (toCreate.size) {
    const { data: created, error } = await supabase
      .from("partners")
      .insert([...toCreate.values()].map((name) => ({ organisation_id: org, name: name.slice(0, 120) })))
      .select("id, name")
    if (error) return { ...result, ok: false, message: "Couldn't add the new partners. Nothing was imported." }
    for (const p of created ?? []) partners.set(key(p.name), p.id)
    for (const row of inserts) {
      const p = row.partner_id
      if (typeof p === "string" && p.startsWith("new:")) row.partner_id = partners.get(p.slice(4)) ?? null
    }
  }

  const table = input.kind === "inventory" ? "inventory_items" : input.kind
  for (let i = 0; i < inserts.length; i += 500) {
    const chunk = inserts.slice(i, i + 500).map((r) => ({ organisation_id: org, ...r }))
    const { error } = await supabase.from(table).insert(chunk)
    if (error) {
      return {
        ...result,
        ok: false,
        imported: i,
        message: `Stopped after ${i} rows: ${error.message}. The rows before that were imported.`,
      }
    }
  }
  for (const u of updates) {
    await supabase.from(table).update(u.values).eq("id", u.id).eq("organisation_id", org)
  }

  await supabase.from("import_runs").insert({
    organisation_id: org,
    kind: input.kind,
    file_name: clean(input.fileName, 200) || null,
    rows_total: rows.length,
    rows_imported: ready,
    rows_skipped: rows.length - ready,
    created_by: w.displayName,
  })
  let movedCount = 0
  for (const m of moves) {
    const done = await rescheduleFixture(org, m.id, m.kickoff, { source: "import", actor: w.displayName })
    if (done) {
      movedCount++
      after(() => alertFixtureChange(org, done.changeId))
    }
  }
  // New matches pick up their contract deliverables straight away.
  const sync = input.kind === "fixtures" ? await syncOrgContracts(org) : null
  for (const p of ["/partners", "/fixtures", "/obligations", "/overview", "/import", "/contracts", "/inventory"]) revalidatePath(p)

  const added = inserts.length ? `${inserts.length} added` : ""
  const changed = updates.length ? `${updates.length} updated` : ""
  const movedText = movedCount ? `${movedCount} ${movedCount === 1 ? "match" : "matches"} moved to a new date or time` : ""
  return {
    ...result,
    imported: ready,
    message: `Imported: ${[added, changed, movedText].filter(Boolean).join(", ")}${toCreate.size ? `, plus ${toCreate.size} new ${toCreate.size === 1 ? "partner" : "partners"}` : ""}.${sync?.created ? ` ${sync.created} ${sync.created === 1 ? "deliverable" : "deliverables"} created from contracts.` : ""}`,
  }
}
