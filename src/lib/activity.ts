// An append-only record of who changed what. Club IT asks for this, and it answers "who moved that?".
// Writing to the log must never break the action it records, so failures are ignored.

import { createAdminClient } from "@/lib/supabase/admin"

export type ActivityInput = {
  org: string
  actor: string
  actorKind?: "staff" | "partner" | "system"
  action: string
  entity: string
  entityId?: string | null
  partnerId?: string | null
  summary: string
}

export async function logActivity(a: ActivityInput) {
  try {
    await createAdminClient()
      .from("activity_log")
      .insert({
        organisation_id: a.org,
        actor: (a.actor || "Someone").slice(0, 120),
        actor_kind: a.actorKind ?? "staff",
        action: a.action.slice(0, 60),
        entity: a.entity.slice(0, 40),
        entity_id: a.entityId ?? null,
        partner_id: a.partnerId ?? null,
        summary: a.summary.slice(0, 500),
      })
  } catch {
    // Never block the user's change because the log failed.
  }
}

export const ENTITY_LABELS: Record<string, string> = {
  partner: "Partners",
  fixture: "Fixtures",
  contract: "Contracts",
  clause: "Clause library",
  right: "Contract rights",
  payment: "Payments",
  deal: "Pipeline",
  proposal: "Proposals",
  obligation: "Deliverables",
  proof: "Proof",
  asset: "Assets",
  guest: "Guests",
  request: "Tickets & hospitality",
  rates: "Rate card",
  settings: "Settings",
  team: "Team",
}
