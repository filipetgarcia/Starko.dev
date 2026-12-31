"use server"

import { revalidatePath } from "next/cache"
import { after } from "next/server"

import type { FormState } from "@/components/action-form"
import { optStr, str, ukDateTime } from "@/lib/form-values"
import { syncOrgContracts } from "@/lib/contracts"
import { createAdminClient } from "@/lib/supabase/admin"
import { getActionWorkspace } from "@/lib/workspace"
import { alertFixtureChange } from "@/lib/alerts"
import { rescheduleFixture } from "@/lib/fixture-changes"

async function orgId() {
  const id = (await getActionWorkspace()).organisation?.id
  if (!id) throw new Error("No workspace")
  return id
}

const clubTz = async () => (await getActionWorkspace()).organisation?.timezone ?? "Europe/London"

function refresh() {
  for (const p of ["/fixtures", "/obligations", "/overview", "/activations", "/partners"]) revalidatePath(p)
}

function read(formData: FormData, tz: string) {
  return {
    opponent: str(formData, "opponent", 120),
    competition: optStr(formData, "competition", 80),
    kickoff: ukDateTime(formData, "kickoff", tz),
    is_home: formData.get("is_home") !== "away",
  }
}

export async function createFixture(_prev: FormState, formData: FormData): Promise<FormState> {
  const org = await orgId()
  const row = read(formData, await clubTz())
  if (!row.opponent) return { ok: false, message: "Who's the opponent?" }
  if (!row.kickoff) return { ok: false, message: "Set the date and kick-off time." }
  const { error } = await createAdminClient()
    .from("fixtures")
    .insert({ organisation_id: org, ...row, kickoff: row.kickoff })
  if (error) return { ok: false, message: "Couldn't add the match. Please try again." }
  // Contracts with "every home match" rights get their deliverables for this match now.
  const sync = await syncOrgContracts(org)
  refresh()
  return {
    ok: true,
    message: `Added vs ${row.opponent}.${sync.created ? ` ${sync.created} ${sync.created === 1 ? "deliverable" : "deliverables"} created from contracts.` : ""}`,
  }
}

export async function updateFixture(fixtureId: string, _prev: FormState, formData: FormData): Promise<FormState> {
  const w = await getActionWorkspace()
  const org = w.organisation!.id
  const row = read(formData, w.organisation!.timezone)
  if (!row.opponent || !row.kickoff) return { ok: false, message: "A match needs an opponent and a kick-off time." }
  const { kickoff, ...rest } = row
  const { data, error } = await createAdminClient()
    .from("fixtures")
    .update(rest)
    .eq("id", fixtureId)
    .eq("organisation_id", org)
    .select("id")
    .maybeSingle()
  if (error || !data) return { ok: false, message: "Couldn't save the changes." }
  // A new kick-off is a reschedule: everything tied to the match moves, and the right people are told.
  const moved = await rescheduleFixture(org, fixtureId, kickoff, { source: "manual", actor: w.displayName })
  if (moved) after(() => alertFixtureChange(org, moved.changeId))
  const sync = moved ? null : await syncOrgContracts(org)
  refresh()
  if (moved) {
    return {
      ok: true,
      message: `Moved.${moved.moved ? ` ${moved.moved} ${moved.moved === 1 ? "date" : "dates"} moved with the match.` : ""} Guest-name deadlines follow the new kick-off.`,
    }
  }
  const changes = sync!.created + sync!.updated + sync!.removed
  return { ok: true, message: `Saved.${changes ? ` ${changes} contract deliverables updated to match.` : ""}` }
}

// A match can be deleted if nothing real is attached. Deliverables a contract created for it, and not
// yet delivered or proven, go with it.
export async function deleteFixture(fixtureId: string): Promise<FormState> {
  const org = await orgId()
  const supabase = createAdminClient()
  const [ob, act] = await Promise.all([
    supabase.from("obligations").select("id, contract_right_id, status, proof(id)").eq("fixture_id", fixtureId).eq("organisation_id", org),
    supabase.from("activations").select("id", { count: "exact", head: true }).eq("fixture_id", fixtureId),
  ])
  const generated = (ob.data ?? []).filter((o) => o.contract_right_id && o.status !== "delivered" && !(o.proof as unknown[]).length)
  const linked = (ob.data?.length ?? 0) - generated.length + (act.count ?? 0)
  if (linked) return { ok: false, message: `Can't delete: ${linked} deliverables or activations are linked to this match.` }
  if (generated.length) await supabase.from("obligations").delete().in("id", generated.map((o) => o.id))
  await supabase.from("fixtures").delete().eq("id", fixtureId).eq("organisation_id", org)
  refresh()
  return { ok: true, message: "Match deleted." }
}
