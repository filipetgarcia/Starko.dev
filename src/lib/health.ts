// Partner health: one score per partner, built from what Starko already knows, with the reasons shown.
// The point is an early warning months before a renewal conversation, not a grade.

import { addDays, daysBetween, fmtDate, todayIso } from "@/lib/format"
import { createAdminClient } from "@/lib/supabase/admin"

export type Band = "healthy" | "watch" | "at_risk" | "new"

export const BAND_LABELS: Record<Band, string> = { healthy: "Healthy", watch: "Watch", at_risk: "At risk", new: "Too early" }
export const BAND_STYLE: Record<Band, string> = {
  healthy: "border-emerald-200 bg-emerald-50 text-emerald-800",
  watch: "border-amber-200 bg-amber-50 text-amber-800",
  at_risk: "border-red-200 bg-red-50 text-red-800",
  new: "border-border bg-muted text-muted-foreground",
}
export const BAND_DOT: Record<Band, string> = {
  healthy: "bg-emerald-500",
  watch: "bg-amber-500",
  at_risk: "bg-red-500",
  new: "bg-muted-foreground/40",
}

export type Reason = { text: string; tone: "good" | "bad" }
export type Health = { partnerId: string; score: number; band: Band; reasons: Reason[]; renewalIn: number | null }

// Season runs July to June: how far through it we are, 0 to 1.
function seasonProgress(today: string) {
  const y = Number(today.slice(0, 4))
  const start = Number(today.slice(5, 7)) >= 7 ? `${y}-07-01` : `${y - 1}-07-01`
  return Math.min(1, Math.max(0, daysBetween(start, today) / 365))
}

export async function getPartnerHealth(org: string, partnerId?: string): Promise<Map<string, Health>> {
  const supabase = createAdminClient()
  const today = todayIso()
  const since = addDays(today, -60)
  const only = partnerId ? { partner_id: partnerId } : {}

  const [partners, obligations, proof, allocations, assets, requests, intel, contracts, deals, links, payments] = await Promise.all([
    supabase.from("partners").select("id, created_at").eq("organisation_id", org).match(partnerId ? { id: partnerId } : {}),
    supabase.from("obligations").select("partner_id, status, due_date").eq("organisation_id", org).lte("due_date", today).match(only),
    supabase
      .from("proof")
      .select("partner_status, created_at, reviewed_at, obligations!inner(partner_id)")
      .eq("organisation_id", org)
      .eq("shared_with_partner", true),
    supabase.from("allocations").select("partner_id, kind, total, allocation_requests(quantity, status)").eq("organisation_id", org).match(only),
    supabase.from("assets").select("partner_id, created_at").eq("organisation_id", org).eq("uploaded_by", "partner").gte("created_at", since),
    supabase.from("allocation_requests").select("partner_id, created_at").eq("organisation_id", org).eq("requested_by", "partner").gte("created_at", since),
    supabase
      .from("intel_items")
      .select("partner_id, title, signal")
      .eq("organisation_id", org)
      .eq("signal", "risk")
      .neq("status", "dismissed")
      .gte("created_at", addDays(today, -90))
      .not("partner_id", "is", null),
    supabase.from("contracts").select("partner_id, ends_on").eq("organisation_id", org).eq("status", "active").gte("ends_on", today),
    supabase.from("deals").select("partner_id, kind, stage").eq("organisation_id", org).eq("kind", "renewal").not("partner_id", "is", null),
    supabase.from("upload_links").select("partner_id").eq("organisation_id", org).neq("status", "revoked").gt("expires_at", new Date().toISOString()),
    supabase.from("contract_payments").select("partner_id, due_date, amount").eq("organisation_id", org).neq("status", "paid").lt("due_date", addDays(today, -14)).match(only),
  ])

  const progress = seasonProgress(today)
  const out = new Map<string, Health>()
  const proofRows = (proof.data ?? []) as unknown as { partner_status: string; created_at: string; reviewed_at: string | null; obligations: { partner_id: string } }[]
  const activeAt = new Map<string, string>()
  for (const r of [...(assets.data ?? []), ...(requests.data ?? [])]) {
    if (r.partner_id && (activeAt.get(r.partner_id) ?? "") < r.created_at) activeAt.set(r.partner_id, r.created_at)
  }
  for (const p of proofRows) {
    const id = p.obligations.partner_id
    if (p.reviewed_at && p.reviewed_at >= since && (activeAt.get(id) ?? "") < p.reviewed_at) activeAt.set(id, p.reviewed_at)
  }
  const hasHub = new Set((links.data ?? []).map((l) => l.partner_id))

  for (const partner of partners.data ?? []) {
    const id = partner.id
    const reasons: Reason[] = []
    let score = 100
    let evidence = 0

    // Delivery: the club's side of the deal.
    const due = (obligations.data ?? []).filter((o) => o.partner_id === id)
    const delivered = due.filter((o) => o.status === "delivered").length
    const overdue = due.filter((o) => o.status !== "delivered" && o.due_date < today).length
    if (due.length) {
      evidence++
      const rate = delivered / due.length
      if (rate >= 0.95) reasons.push({ text: `${delivered} of ${due.length} deliverables done`, tone: "good" })
      else if (rate < 0.75) score -= 25
      else if (rate < 0.9) score -= 10
      if (overdue) {
        score -= Math.min(20, overdue * 5)
        reasons.push({ text: `${overdue} deliverable${overdue === 1 ? "" : "s"} overdue`, tone: "bad" })
      }
    }

    // Proof: is the partner happy with what they see?
    const mine = proofRows.filter((p) => p.obligations.partner_id === id)
    const queried = mine.filter((p) => p.partner_status === "queried").length
    const approved = mine.filter((p) => p.partner_status === "approved").length
    const waiting = mine.filter((p) => p.partner_status === "pending" && p.created_at < addDays(today, -21)).length
    if (mine.length) evidence++
    if (queried) {
      score -= Math.min(20, queried * 10)
      reasons.push({ text: `${queried} proof${queried === 1 ? "" : "s"} queried by the partner`, tone: "bad" })
    } else if (approved >= 2) reasons.push({ text: `${approved} proofs signed off`, tone: "good" })
    if (waiting >= 3) {
      score -= 5
      reasons.push({ text: `${waiting} proofs unseen for 3+ weeks`, tone: "bad" })
    }

    // Tickets and hospitality: unused benefits are the classic sign a partner has stopped caring.
    // Only seats count here: unused parking or player appearances say little about how a partner feels.
    const allocs = (allocations.data ?? []).filter((a) => a.partner_id === id && a.total > 0 && (a.kind === "tickets" || a.kind === "hospitality"))
    const total = allocs.reduce((n, a) => n + a.total, 0)
    const used = allocs.reduce(
      (n, a) => n + (a.allocation_requests ?? []).filter((r) => r.status !== "declined").reduce((m, r) => m + r.quantity, 0),
      0
    )
    if (total && progress > 0.25) {
      evidence++
      const share = used / total
      if (share < progress * 0.4) {
        score -= 15
        reasons.push({ text: `Only ${used} of ${total} tickets and seats used, ${Math.round(progress * 100)}% into the season`, tone: "bad" })
      } else if (share >= progress * 0.8) reasons.push({ text: `Using their tickets (${used} of ${total})`, tone: "good" })
    }

    // Engagement in their hub.
    if (hasHub.has(id)) {
      const last = activeAt.get(id)
      if (!last) {
        score -= 10
        reasons.push({ text: "No activity in their hub for 60+ days", tone: "bad" })
      } else reasons.push({ text: `Active in their hub (${fmtDate(last)})`, tone: "good" })
    }

    // Money: a payment more than two weeks late is a signal on its own.
    const late = (payments.data ?? []).filter((p) => p.partner_id === id)
    if (late.length) {
      score -= late.length > 1 ? 20 : 12
      reasons.push({ text: `${late.length} payment${late.length === 1 ? "" : "s"} more than two weeks late (oldest due ${fmtDate(late.sort((a, b) => a.due_date.localeCompare(b.due_date))[0].due_date)})`, tone: "bad" })
    }

    // News.
    const risk = (intel.data ?? []).filter((i) => i.partner_id === id)
    if (risk.length) {
      score -= 15
      reasons.push({ text: `In the news: ${risk[0].title}`, tone: "bad" })
    }

    // Renewal timing.
    const contract = (contracts.data ?? []).filter((c) => c.partner_id === id).sort((a, b) => a.ends_on.localeCompare(b.ends_on))[0]
    const renewalIn = contract ? daysBetween(today, contract.ends_on) : null
    const renewal = (deals.data ?? []).find((d) => d.partner_id === id)
    if (renewal?.stage === "lost") {
      score -= 40
      reasons.push({ text: "Renewal marked lost", tone: "bad" })
    } else if (renewal?.stage === "won") reasons.push({ text: "Renewed", tone: "good" })
    else if (renewalIn !== null && renewalIn <= 120) {
      const early = !renewal || renewal.stage === "lead"
      if (early) {
        score -= renewalIn <= 60 ? 15 : 8
        reasons.push({ text: `Contract ends ${fmtDate(contract!.ends_on)} and renewal talks haven't started`, tone: "bad" })
      }
    }

    score = Math.max(0, Math.min(100, score))
    const band: Band = evidence === 0 && reasons.length === 0 ? "new" : score >= 75 ? "healthy" : score >= 50 ? "watch" : "at_risk"
    // Worst news first.
    reasons.sort((a, b) => (a.tone === b.tone ? 0 : a.tone === "bad" ? -1 : 1))
    out.set(id, { partnerId: id, score, band, reasons, renewalIn })
  }
  return out
}
