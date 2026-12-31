import { addDays, fmtDate, todayIso } from "@/lib/format"
import { createAdminClient } from "@/lib/supabase/admin"

export type Stage = "lead" | "contacted" | "meeting" | "proposal" | "negotiation" | "won" | "lost"
export type DealKind = "new" | "renewal" | "upsell"

export const STAGES: { key: Stage; label: string; chance: number }[] = [
  { key: "lead", label: "Lead", chance: 10 },
  { key: "contacted", label: "Contacted", chance: 20 },
  { key: "meeting", label: "Meeting", chance: 40 },
  { key: "proposal", label: "Proposal sent", chance: 60 },
  { key: "negotiation", label: "Negotiating", chance: 80 },
  { key: "won", label: "Won", chance: 100 },
  { key: "lost", label: "Lost", chance: 0 },
]
export const OPEN_STAGES: Stage[] = ["lead", "contacted", "meeting", "proposal", "negotiation"]
export const stageLabel = (s: Stage) => STAGES.find((x) => x.key === s)?.label ?? s
export const stageChance = (s: Stage) => STAGES.find((x) => x.key === s)?.chance ?? 0

export const KIND_LABELS: Record<DealKind, string> = { new: "New business", renewal: "Renewal", upsell: "Upsell" }

export const money = (n: number | null | undefined) =>
  n === null || n === undefined
    ? "–"
    : new Intl.NumberFormat("en-GB", { style: "currency", currency: "GBP", maximumFractionDigits: 0 }).format(Number(n))

export type Deal = {
  id: string
  kind: DealKind
  title: string
  partner_id: string | null
  prospect_id: string | null
  contract_id: string | null
  stage: Stage
  annual_value: number | null
  expected_close: string | null
  next_step: string | null
  next_step_due: string | null
  owner_name: string | null
  lost_reason: string | null
  source: string | null
  closed_at: string | null
  created_at: string
  updated_at: string
  partners: { name: string } | null
  prospects: { name: string } | null
}

export const DEAL_COLUMNS =
  "id, kind, title, partner_id, prospect_id, contract_id, stage, annual_value, expected_close, next_step, next_step_due, owner_name, lost_reason, source, closed_at, created_at, updated_at, partners(name), prospects(name)"

export const companyName = (d: Pick<Deal, "partners" | "prospects">) => d.partners?.name ?? d.prospects?.name ?? "Unknown"

// Every active contract ending within six months gets a renewal deal, once.
// Started early on purpose: renewals are won on the delivery record, months before the end date.
export async function ensureRenewals(org: string) {
  const supabase = createAdminClient()
  const today = todayIso()
  const [{ data: contracts }, { data: existing }] = await Promise.all([
    supabase
      .from("contracts")
      .select("id, partner_id, title, ends_on, annual_value, partners(name)")
      .eq("organisation_id", org)
      .eq("status", "active")
      .gte("ends_on", today)
      .lte("ends_on", addDays(today, 183)),
    supabase.from("deals").select("contract_id").eq("organisation_id", org).eq("kind", "renewal").not("contract_id", "is", null),
  ])
  const covered = new Set((existing ?? []).map((d) => d.contract_id))
  const rows = (contracts ?? [])
    .filter((c) => !covered.has(c.id))
    .map((c) => {
      const close = addDays(c.ends_on, -30)
      return {
        organisation_id: org,
        kind: "renewal",
        title: `Renewal: ${(c.partners as unknown as { name: string } | null)?.name ?? c.title}`,
        partner_id: c.partner_id,
        contract_id: c.id,
        stage: "lead",
        annual_value: c.annual_value,
        expected_close: close < today ? c.ends_on : close,
        next_step: "Send the season delivery report and book a renewal meeting",
        next_step_due: addDays(today, 7),
        source: `Contract ends ${fmtDate(c.ends_on)} ${c.ends_on.slice(0, 4)}`,
      }
    })
  if (rows.length) {
    const { data: made } = await supabase.from("deals").insert(rows).select("id, source")
    if (made?.length)
      await supabase.from("deal_activities").insert(
        made.map((d) => ({ organisation_id: org, deal_id: d.id, kind: "system", body: `Renewal added automatically. ${d.source}.`, created_by: "Starko" }))
      )
  }
  return rows.length
}

// How the partnership is going, for renewal conversations: the evidence, not opinion.
export async function deliveryRecord(org: string, partnerId: string) {
  const supabase = createAdminClient()
  const today = todayIso()
  const [{ data: obligations }, { data: requests }] = await Promise.all([
    supabase
      .from("obligations")
      .select("status, due_date, proof(partner_status)")
      .eq("organisation_id", org)
      .eq("partner_id", partnerId)
      .lte("due_date", today),
    supabase.from("allocation_requests").select("quantity, status").eq("organisation_id", org).eq("partner_id", partnerId),
  ])
  const due = obligations ?? []
  const delivered = due.filter((o) => o.status === "delivered")
  const proof = due.flatMap((o) => (o.proof ?? []) as { partner_status: string | null }[])
  return {
    due: due.length,
    delivered: delivered.length,
    rate: due.length ? Math.round((delivered.length / due.length) * 100) : null,
    proof: proof.length,
    signedOff: proof.filter((p) => p.partner_status === "approved").length,
    queried: proof.filter((p) => p.partner_status === "queried").length,
    ticketsUsed: (requests ?? []).filter((r) => r.status === "confirmed").reduce((n, r) => n + r.quantity, 0),
  }
}
