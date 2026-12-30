import { addDays, todayIso } from "@/lib/format"
import { withProofUrls } from "@/lib/storage"
import { createAdminClient } from "@/lib/supabase/admin"

export type Period = { from: string; to: string; label: string; key: string }

// Seasons run July to June.
export function seasonOf(iso: string) {
  const [y, m] = iso.split("-").map(Number)
  const start = m >= 7 ? y : y - 1
  return { from: `${start}-07-01`, to: `${start + 1}-06-30`, label: `${start}/${String(start + 1).slice(2)} season` }
}

const isIso = (v: unknown): v is string => typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v)

export function readPeriod(sp: Record<string, string | string[] | undefined>): Period {
  const today = todayIso()
  const p = sp.period
  if (p === "30d") return { from: addDays(today, -30), to: today, label: "Last 30 days", key: "30d" }
  if (p === "month") {
    const from = `${today.slice(0, 7)}-01`
    return { from, to: today, label: "This month so far", key: "month" }
  }
  if (p === "custom" && isIso(sp.from) && isIso(sp.to) && sp.from <= sp.to) {
    return { from: sp.from, to: sp.to, label: "Custom dates", key: "custom" }
  }
  return { ...seasonOf(today), key: "season" }
}

export const PERIOD_OPTIONS = [
  ["season", "This season"],
  ["month", "This month"],
  ["30d", "Last 30 days"],
] as const

export type ReportDeliverable = {
  id: string
  title: string
  placement: string | null
  source: string
  due_date: string
  status: string
  fixture: { opponent: string; kickoff: string } | null
  proof: {
    id: string
    title: string | null
    note: string | null
    url: string | null
    mime_type: string | null
    partner_status: string | null
    shared_with_partner: boolean | null
  }[]
}

export type PartnerReport = Awaited<ReturnType<typeof getPartnerReport>>

// One partner's delivery for a period: what was owed, what was delivered, the proof, and the extras.
export async function getPartnerReport(org: string, partnerId: string, period: Period, audience: "club" | "partner") {
  const supabase = createAdminClient()
  const [orgRes, partnerRes, obligationsRes, activationsRes, allocationsRes, requestsRes, assetsRes] = await Promise.all([
    supabase.from("organisations").select("name").eq("id", org).single(),
    supabase.from("partners").select("id, name, tier, contact_name, contract_end").eq("id", partnerId).eq("organisation_id", org).maybeSingle(),
    supabase
      .from("obligations")
      .select(
        "id, title, placement, source, due_date, status, fixtures(opponent, kickoff), proof(id, title, note, file_path, external_url, mime_type, partner_status, shared_with_partner, created_at)"
      )
      .eq("organisation_id", org)
      .eq("partner_id", partnerId)
      .gte("due_date", period.from)
      .lte("due_date", period.to)
      .order("due_date"),
    supabase
      .from("activations")
      .select("id, title, activation_date, status, activation_steps(done_at)")
      .eq("organisation_id", org)
      .eq("partner_id", partnerId)
      .gte("activation_date", period.from)
      .lte("activation_date", period.to)
      .neq("status", "cancelled")
      .order("activation_date"),
    supabase.from("allocations").select("id, kind, label, season, total").eq("organisation_id", org).eq("partner_id", partnerId),
    supabase
      .from("allocation_requests")
      .select("allocation_id, quantity, status, created_at")
      .eq("organisation_id", org)
      .eq("partner_id", partnerId),
    supabase
      .from("assets")
      .select("id", { count: "exact", head: true })
      .eq("organisation_id", org)
      .eq("partner_id", partnerId)
      .eq("lifecycle", "live"),
  ])
  if (!partnerRes.data) return null

  type RawProof = {
    id: string
    title: string | null
    note: string | null
    file_path: string | null
    external_url: string | null
    mime_type: string | null
    partner_status: string | null
    shared_with_partner: boolean | null
  }
  const rows = obligationsRes.data ?? []
  // One request for every proof file's link, rather than one per deliverable.
  const allRaw = rows.flatMap((o, index) =>
    ((o.proof ?? []) as RawProof[])
      // Partners only see proof the club has shared with them.
      .filter((p) => audience === "club" || p.shared_with_partner !== false)
      .map((p) => ({ ...p, index }))
  )
  const withUrls = await withProofUrls(allRaw)
  const deliverables: ReportDeliverable[] = rows.map((o, index) => ({
    id: o.id,
    title: o.title,
    placement: o.placement,
    source: o.source,
    due_date: o.due_date,
    status: o.status,
    fixture: (o.fixtures as unknown as ReportDeliverable["fixture"]) ?? null,
    proof: withUrls
      .filter((p) => p.index === index)
      .map(({ id, title, note, url, mime_type, partner_status, shared_with_partner }) => ({
        id,
        title,
        note,
        url,
        mime_type,
        partner_status,
        shared_with_partner,
      })),
  }))

  const today = todayIso()
  const p = sp.period
  if (p === "30d") return { from: addDays(today, -30), to: today, label: "Last 30 days", key: "30d" }
  if (p === "month") {
    const from = `${today.slice(0, 7)}-01`
    return { from, to: today, label: "This month so far", key: "month" }
  }
  if (p === "custom" && isIso(sp.from) && isIso(sp.to) && sp.from <= sp.to) {
    return { from: sp.from, to: sp.to, label: "Custom dates", key: "custom" }
  }
  return { ...seasonOf(today), key: "season" }
}

export const PERIOD_OPTIONS = [
  ["season", "This season"],
  ["month", "This month"],
  ["30d", "Last 30 days"],
] as const

export type ReportDeliverable = {
  id: string
  title: string
  placement: string | null
  source: string
  due_date: string
  status: string
  fixture: { opponent: string; kickoff: string } | null
  proof: {
    id: string
    title: string | null
    note: string | null
    url: string | null
    mime_type: string | null
    partner_status: string | null
    shared_with_partner: boolean | null
  }[]
}

export type PartnerReport = Awaited<ReturnType<typeof getPartnerReport>>

// One partner's delivery for a period: what was owed, what was delivered, the proof, and the extras.
export async function getPartnerReport(org: string, partnerId: string, period: Period, audience: "club" | "partner") {
  const supabase = createAdminClient()
  const [orgRes, partnerRes, obligationsRes, activationsRes, allocationsRes, requestsRes, assetsRes] = await Promise.all([
    supabase.from("organisations").select("name").eq("id", org).single(),
    supabase.from("partners").select("id, name, tier, contact_name, contract_end").eq("id", partnerId).eq("organisation_id", org).maybeSingle(),
    supabase
      .from("obligations")
      .select(
        "id, title, placement, source, due_date, status, fixtures(opponent, kickoff), proof(id, title, note, file_path, external_url, mime_type, partner_status, shared_with_partner, created_at)"
      )
      .eq("organisation_id", org)
      .eq("partner_id", partnerId)
      .gte("due_date", period.from)
      .lte("due_date", period.to)
      .order("due_date"),
    supabase
      .from("activations")
      .select("id, title, activation_date, status, activation_steps(done_at)")
      .eq("organisation_id", org)
      .eq("partner_id", partnerId)
      .gte("activation_date", period.from)
      .lte("activation_date", period.to)
      .neq("status", "cancelled")
      .order("activation_date"),
    supabase.from("allocations").select("id, kind, label, season, total").eq("organisation_id", org).eq("partner_id", partnerId),
    supabase
      .from("allocation_requests")
      .select("allocation_id, quantity, status, created_at")
      .eq("organisation_id", org)
      .eq("partner_id", partnerId),
    supabase
      .from("assets")
      .select("id", { count: "exact", head: true })
      .eq("organisation_id", org)
      .eq("partner_id", partnerId)
      .eq("lifecycle", "live"),
  ])
  if (!partnerRes.data) return null

  const deliverables: ReportDeliverable[] = []
  for (const o of obligationsRes.data ?? []) {
    const rawProof = ((o.proof ?? []) as { shared_with_partner: boolean | null }[]).filter(
      // Partners only see proof the club has shared with them.
      (p) => audience === "club" || p.shared_with_partner !== false
    ) as {
      id: string
      title: string | null
      note: string | null
      file_path: string | null
      external_url: string | null
      mime_type: string | null
      partner_status: string | null
      shared_with_partner: boolean | null
    }[]
    const proof = await withProofUrls(rawProof)
    deliverables.push({
      id: o.id,
      title: o.title,
      placement: o.placement,
      source: o.source,
      due_date: o.due_date,
      status: o.status,
      fixture: (o.fixtures as unknown as ReportDeliverable["fixture"]) ?? null,
      proof: proof.map(({ id, title, note, url, mime_type, partner_status, shared_with_partner }) => ({
        id,
        title,
        note,
        url,
        mime_type,
        partner_status,
        shared_with_partner,
      })),
    })
  }

  const today = todayIso()
  const delivered = deliverables.filter((d) => d.status === "delivered")
  const due = deliverables.filter((d) => d.due_date <= today)
  const withProof = delivered.filter((d) => d.proof.length > 0)
  const allProof = deliverables.flatMap((d) => d.proof)
  const signedOff = allProof.filter((p) => p.partner_status === "approved")
  const queried = allProof.filter((p) => p.partner_status === "queried")
  const overdue = deliverables.filter((d) => d.status !== "delivered" && d.due_date < today)
  const upcoming = deliverables.filter((d) => d.status !== "delivered" && d.due_date >= today)

  // Group by match (or "Not tied to a match").
  const groups = new Map<string, { label: string; date: string; items: ReportDeliverable[] }>()
  for (const d of deliverables) {
    const k = d.fixture ? `${d.fixture.kickoff}|${d.fixture.opponent}` : "~none"
    const g = groups.get(k) ?? {
      label: d.fixture ? `vs ${d.fixture.opponent}` : "Not tied to a match",
      date: d.fixture?.kickoff ?? "",
      items: [],
    }
    g.items.push(d)
    groups.set(k, g)
  }

  const used = new Map<string, number>()
  for (const r of requestsRes.data ?? []) {
    if (r.status === "confirmed") used.set(r.allocation_id, (used.get(r.allocation_id) ?? 0) + r.quantity)
  }

  const activations = (activationsRes.data ?? []).map((a) => {
    const steps = (a.activation_steps ?? []) as { done_at: string | null }[]
    return {
      id: a.id,
      title: a.title,
      date: a.activation_date,
      status: a.status,
      steps: steps.length,
      stepsDone: steps.filter((s) => s.done_at).length,
    }
  })

  return {
    organisation: orgRes.data?.name ?? "",
    partner: partnerRes.data,
    period,
    audience,
    generatedAt: new Date().toISOString(),
    today,
    totals: {
      deliverables: deliverables.length,
      due: due.length,
      delivered: delivered.length,
      deliveredOnDue: due.length ? Math.round((due.filter((d) => d.status === "delivered").length / due.length) * 100) : null,
      withProof: withProof.length,
      proofItems: allProof.length,
      signedOff: signedOff.length,
      queried: queried.length,
      overdue: overdue.length,
      upcoming: upcoming.length,
      liveAssets: assetsRes.count ?? 0,
    },
    groups: [...groups.values()].sort((a, b) => (a.date || "9999").localeCompare(b.date || "9999")),
    overdue,
    activations,
    allocations: (allocationsRes.data ?? []).map((a) => ({ ...a, used: used.get(a.id) ?? 0 })),
    byPlacement: Object.entries(
      deliverables.reduce<Record<string, { total: number; delivered: number }>>((acc, d) => {
        const k = d.placement ?? "other"
        acc[k] = acc[k] ?? { total: 0, delivered: 0 }
        acc[k].total++
        if (d.status === "delivered") acc[k].delivered++
        return acc
      }, {})
    ).sort((a, b) => b[1].total - a[1].total),
  }
}
