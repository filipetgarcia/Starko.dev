import { createAdminClient } from "@/lib/supabase/admin"

export type SourceKind = "league" | "agency" | "partner" | "in_house" | "advertiser" | "club" | "other"

export const SOURCE_KIND_LABELS: Record<SourceKind, string> = {
  league: "League",
  agency: "Agency",
  partner: "Partners",
  in_house: "In-house marketing",
  advertiser: "Local advertisers",
  club: "Club messaging",
  other: "Other",
}

export type Screen = {
  id: string
  name: string
  placement: string | null
  supplier_name: string | null
  supplier_email: string | null
  position: number
}

export type Source = { id: string; name: string; kind: SourceKind; partner_id: string | null; position: number }

export type SheetItem = {
  id: string
  screen_id: string
  source_id: string | null
  subgroup: string | null
  title: string
  state: "new" | "running" | "removing"
  checked_at: string | null
  checked_by: string | null
  obligation_id: string | null
  note: string | null
  position: number
  obligation: { title: string; status: string; partner_id: string | null } | null
}

export type ChecklistItem = { id: string; title: string; screen_id: string | null; done_at: string | null; done_by: string | null; position: number }

const ITEM_COLUMNS =
  "id, screen_id, source_id, subgroup, title, state, checked_at, checked_by, obligation_id, note, position, obligations(title, status, partner_id)"

export async function getSetup(org: string) {
  const supabase = createAdminClient()
  const [screens, sources, template] = await Promise.all([
    supabase.from("screens").select("id, name, placement, supplier_name, supplier_email, position").eq("organisation_id", org).order("position"),
    supabase.from("content_sources").select("id, name, kind, partner_id, position").eq("organisation_id", org).order("position"),
    supabase.from("checklist_templates").select("id, title, screen_id, position").eq("organisation_id", org).order("position"),
  ])
  return {
    screens: (screens.data ?? []) as Screen[],
    sources: (sources.data ?? []) as Source[],
    template: (template.data ?? []) as { id: string; title: string; screen_id: string | null; position: number }[],
  }
}

export async function getSheet(org: string, fixtureId: string) {
  const supabase = createAdminClient()
  const [items, checklist] = await Promise.all([
    supabase.from("match_content").select(ITEM_COLUMNS).eq("organisation_id", org).eq("fixture_id", fixtureId).order("position"),
    supabase.from("match_checklist").select("id, title, screen_id, done_at, done_by, position").eq("organisation_id", org).eq("fixture_id", fixtureId).order("position"),
  ])
  return {
    items: (items.data ?? []).map((i) => ({ ...i, obligation: i.obligations })) as unknown as SheetItem[],
    checklist: (checklist.data ?? []) as ChecklistItem[],
  }
}

// A source for a partner's content: theirs if the club set one up, otherwise the shared "Partners" group.
async function partnerSource(org: string, partnerId: string | null, sources: Source[]) {
  const own = partnerId ? sources.find((s) => s.partner_id === partnerId) : undefined
  if (own) return own.id
  const shared = sources.find((s) => s.kind === "partner" && !s.partner_id)
  if (shared) return shared.id
  const { data } = await createAdminClient()
    .from("content_sources")
    .insert({ organisation_id: org, name: "Partners", kind: "partner", position: sources.length })
    .select("id, name, kind, partner_id, position")
    .single()
  if (data) sources.push(data as Source)
  return data?.id ?? null
}

// Adds a line for every deliverable at this match that runs on one of the screens, unless it's already there.
export async function pullDeliverables(org: string, fixtureId: string) {
  const supabase = createAdminClient()
  const { screens, sources } = await getSetup(org)
  const [{ data: obligations }, { data: items }] = await Promise.all([
    supabase
      .from("obligations")
      .select("id, title, placement, partner_id, contract_right_id, partners(name)")
      .eq("organisation_id", org)
      .eq("fixture_id", fixtureId),
    supabase.from("match_content").select("id, screen_id, source_id, obligation_id, title").eq("fixture_id", fixtureId),
  ])
  const linked = new Set((items ?? []).map((i) => i.obligation_id).filter(Boolean))
  const inserts: Record<string, unknown>[] = []
  let added = 0
  let position = items?.length ?? 0
  for (const o of obligations ?? []) {
    if (linked.has(o.id)) continue
    const screen = screens.find((s) => s.placement && s.placement === o.placement)
    if (!screen) continue
    const partnerName = (o.partners as unknown as { name: string } | null)?.name
    const sourceId = await partnerSource(org, o.partner_id, sources)
    // A carried-over line for the same partner on this screen takes the deliverable instead of a duplicate.
    const carried = (items ?? []).find(
      (i) => !i.obligation_id && i.screen_id === screen.id && partnerName && i.title.toLowerCase() === partnerName.toLowerCase()
    )
    if (carried) {
      await supabase.from("match_content").update({ obligation_id: o.id }).eq("id", carried.id)
      carried.obligation_id = o.id
    } else {
      inserts.push({
        organisation_id: org,
        fixture_id: fixtureId,
        screen_id: screen.id,
        source_id: sourceId,
        title: partnerName ?? o.title,
        note: partnerName ? o.title : null,
        state: "new",
        obligation_id: o.id,
        position: position++,
      })
      added++
    }
  }
  // All new lines in one request.
  if (inserts.length) await supabase.from("match_content").insert(inserts)
  return added
}

// Starts a match's sheet from the last match that had one: running content carries over (already checked),
// anything marked to come off is dropped, and the checklist starts fresh from the template.
export async function startSheet(org: string, fixtureId: string) {
  const supabase = createAdminClient()
  const { data: fixture } = await supabase
    .from("fixtures")
    .select("id, kickoff, sheet_started_at")
    .eq("id", fixtureId)
    .eq("organisation_id", org)
    .maybeSingle()
  if (!fixture) return { carried: 0, added: 0, from: null as string | null }
  if (fixture.sheet_started_at) return { carried: 0, added: await pullDeliverables(org, fixtureId), from: null }

  const { data: previous } = await supabase
    .from("fixtures")
    .select("id, opponent, kickoff")
    .eq("organisation_id", org)
    .not("sheet_started_at", "is", null)
    .lt("kickoff", fixture.kickoff)
    .order("kickoff", { ascending: false })
    .limit(1)
    .maybeSingle()

  let carried = 0
  if (previous) {
    const { data: prevItems } = await supabase
      .from("match_content")
      .select("screen_id, source_id, subgroup, title, state, checked_at, checked_by, asset_id, note, position")
      .eq("fixture_id", previous.id)
      .neq("state", "removing")
      .order("position")
    const rows = (prevItems ?? []).map((i) => ({
      organisation_id: org,
      fixture_id: fixtureId,
      screen_id: i.screen_id,
      source_id: i.source_id,
      subgroup: i.subgroup,
      title: i.title,
      state: "running",
      // Content that was checked last time is already on the system.
      checked_at: i.checked_at,
      checked_by: i.checked_by,
      asset_id: i.asset_id,
      note: null,
      position: i.position,
    }))
    if (rows.length) await supabase.from("match_content").insert(rows)
    carried = rows.length
  }

  const { template } = await getSetup(org)
  if (template.length) {
    await supabase.from("match_checklist").insert(
      template.map((t) => ({ organisation_id: org, fixture_id: fixtureId, title: t.title, screen_id: t.screen_id, position: t.position }))
    )
  }
  await supabase.from("fixtures").update({ sheet_started_at: new Date().toISOString() }).eq("id", fixtureId)
  const added = await pullDeliverables(org, fixtureId)
  return { carried, added, from: previous ? previous.opponent : null }
}

// The list a screen supplier needs: what's going on, what's coming off, what keeps running.
export function supplierList(
  screen: Screen,
  items: SheetItem[],
  sources: Source[],
  match: { title: string; when: string }
) {
  const mine = items.filter((i) => i.screen_id === screen.id)
  const label = (i: SheetItem) => {
    const source = sources.find((s) => s.id === i.source_id)
    return [source?.name, i.subgroup, i.title].filter(Boolean).join(" / ") + (i.note ? ` (${i.note})` : "")
  }
  const section = (title: string, list: SheetItem[]) => (list.length ? [`${title}:`, ...list.map((i) => `- ${label(i)}`), ""] : [])
  const lines = [
    `${screen.name}: ${match.title}, ${match.when}`,
    "",
    ...section("New this match, please add", mine.filter((i) => i.state === "new")),
    ...section("Coming off, please remove", mine.filter((i) => i.state === "removing")),
    ...section("Keep running", mine.filter((i) => i.state === "running")),
  ]
  const unchecked = mine.filter((i) => i.state !== "removing" && !i.checked_at)
  return { text: lines.join("\n").trim(), unchecked: unchecked.length, count: mine.length }
}

export const DEFAULT_SCREENS = [
  { name: "LED", placement: "led" },
  { name: "Exterior screen", placement: "concourse" },
  { name: "In-bowl screen and IPTV", placement: "in_bowl" },
  { name: "Banner ads", placement: "other" },
]

export const DEFAULT_SOURCES: { name: string; kind: SourceKind }[] = [
  { name: "League", kind: "league" },
  { name: "Agency", kind: "agency" },
  { name: "Partners", kind: "partner" },
  { name: "In-house marketing", kind: "in_house" },
  { name: "Local advertisers", kind: "advertiser" },
  { name: "Club messaging", kind: "club" },
]

// Screen index refers to DEFAULT_SCREENS, for supplier steps.
export const DEFAULT_CHECKLIST: { title: string; screen?: number }[] = [
  { title: "League commercial actions" },
  { title: "In-house content ready" },
  { title: "Agency content ready" },
  { title: "Partner content ready" },
  { title: "Artwork sent to the LED supplier", screen: 0 },
  { title: "Half-time activation planned" },
  { title: "In-play running order (MRO) built" },
  { title: "Full LED overview checked" },
  { title: "In-bowl content and PA announcements sent", screen: 2 },
  { title: "Matchday details email sent" },
  { title: "Exterior screen and IPTV content sent", screen: 1 },
  { title: "Matchday planning updated" },
  { title: "League match manager updated" },
  { title: "Half-time activation contestants and disclaimers" },
  { title: "LED checks on the day" },
]
