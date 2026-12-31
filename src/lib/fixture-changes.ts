// Rescheduled fixtures. When a kick-off moves, everything tied to the match moves with it:
// contract deliverables (re-synced), one-off deliverables and activation plans (shifted by the same number of days),
// and guest-name deadlines (worked out from the kick-off, so they follow on their own).
// The change is recorded, logged, and the caller sends the alerts after responding.

import { logActivity } from "@/lib/activity"
import { syncOrgContracts } from "@/lib/contracts"
import { addDays, daysBetween, fmtDateTime } from "@/lib/format"
import { createAdminClient } from "@/lib/supabase/admin"
import { dayIn, setRequestTz } from "@/lib/tz"

export type Reschedule = { changeId: string; days: number; moved: number; from: string; to: string } | null

export async function rescheduleFixture(
  org: string,
  fixtureId: string,
  newKickoff: string,
  opts: { source: "manual" | "import" | "sync"; actor: string; actorKind?: "staff" | "system" }
): Promise<Reschedule> {
  const supabase = createAdminClient()
  const [{ data: fx }, { data: orgRow }] = await Promise.all([
    supabase.from("fixtures").select("id, opponent, kickoff, is_home").eq("id", fixtureId).eq("organisation_id", org).maybeSingle(),
    supabase.from("organisations").select("timezone").eq("id", org).single(),
  ])
  if (!fx || new Date(fx.kickoff).getTime() === new Date(newKickoff).getTime()) return null
  const tz = orgRow?.timezone ?? "Europe/London"
  setRequestTz(tz)
  const days = daysBetween(dayIn(fx.kickoff, tz), dayIn(newKickoff, tz))

  await supabase.from("fixtures").update({ kickoff: newKickoff }).eq("id", fixtureId)
  let moved = 0

  if (days !== 0) {
    // One-off deliverables for this match keep their distance from it (e.g. "artwork 3 days before").
    const { data: manual } = await supabase
      .from("obligations")
      .select("id, due_date")
      .eq("organisation_id", org)
      .eq("fixture_id", fixtureId)
      .is("contract_right_id", null)
      .neq("status", "delivered")
    for (const o of manual ?? []) {
      await supabase.from("obligations").update({ due_date: addDays(o.due_date, days) }).eq("id", o.id)
      moved++
    }
    // Activation plans for this match, and their unfinished steps.
    const { data: acts } = await supabase
      .from("activations")
      .select("id, activation_date, activation_steps(id, due_date, done_at)")
      .eq("organisation_id", org)
      .eq("fixture_id", fixtureId)
    for (const a of (acts ?? []) as { id: string; activation_date: string | null; activation_steps: { id: string; due_date: string | null; done_at: string | null }[] }[]) {
      if (a.activation_date) {
        await supabase.from("activations").update({ activation_date: addDays(a.activation_date, days) }).eq("id", a.id)
        moved++
      }
      for (const s of a.activation_steps) {
        if (s.done_at || !s.due_date) continue
        await supabase.from("activation_steps").update({ due_date: addDays(s.due_date, days) }).eq("id", s.id)
        moved++
      }
    }
  }
  // Contract deliverables are worked out from the fixture list, so a re-sync moves them (and handles a move out of a contract's dates).
  const sync = await syncOrgContracts(org)
  moved += sync.updated + sync.created + sync.removed

  const { data: change } = await supabase
    .from("fixture_changes")
    .insert({ organisation_id: org, fixture_id: fixtureId, old_kickoff: fx.kickoff, new_kickoff: newKickoff, source: opts.source, changed_by: opts.actor, moved_items: moved })
    .select("id")
    .single()
  const title = `${fx.is_home ? "vs" : "at"} ${fx.opponent}`
  await logActivity({
    org,
    actor: opts.actor,
    actorKind: opts.actorKind ?? "staff",
    action: "fixture.moved",
    entity: "fixture",
    entityId: fixtureId,
    summary: `Moved ${title}: ${fmtDateTime(fx.kickoff)} → ${fmtDateTime(newKickoff)}${moved ? ` (${moved} ${moved === 1 ? "date" : "dates"} moved with it)` : ""}`,
  })
  return change ? { changeId: change.id, days, moved, from: fx.kickoff, to: newKickoff } : null
}
