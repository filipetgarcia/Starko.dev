"use server"

import { revalidatePath } from "next/cache"

import type { FormState } from "@/components/action-form"
import { optStr, str, ukDateTime } from "@/lib/form-values"
import { createAdminClient } from "@/lib/supabase/admin"
import { getActionWorkspace } from "@/lib/workspace"

async function orgId() {
  const id = (await getActionWorkspace()).organisation?.id
  if (!id) throw new Error("No workspace")
  return id
}

function refresh() {
  for (const p of ["/fixtures", "/obligations", "/overview", "/activations", "/partners"]) revalidatePath(p)
}

function read(formData: FormData) {
  return {
    opponent: str(formData, "opponent", 120),
    competition: optStr(formData, "competition", 80),
    kickoff: ukDateTime(formData, "kickoff"),
    is_home: formData.get("is_home") !== "away",
  }
}

export async function createFixture(_prev: FormState, formData: FormData): Promise<FormState> {
  const org = await orgId()
  const row = read(formData)
  if (!row.opponent) return { ok: false, message: "Who's the opponent?" }
  if (!row.kickoff) return { ok: false, message: "Set the date and kick-off time." }
  const { error } = await createAdminClient()
    .from("fixtures")
    .insert({ organisation_id: org, ...row, kickoff: row.kickoff })
  if (error) return { ok: false, message: "Couldn't add the match. Please try again." }
  refresh()
  return { ok: true, message: `Added vs ${row.opponent}.` }
}

export async function updateFixture(fixtureId: string, _prev: FormState, formData: FormData): Promise<FormState> {
  const org = await orgId()
  const row = read(formData)
  if (!row.opponent || !row.kickoff) return { ok: false, message: "A match needs an opponent and a kick-off time." }
  const { data, error } = await createAdminClient()
    .from("fixtures")
    .update({ ...row, kickoff: row.kickoff })
    .eq("id", fixtureId)
    .eq("organisation_id", org)
    .select("id")
    .maybeSingle()
  if (error || !data) return { ok: false, message: "Couldn't save the changes." }
  refresh()
  return { ok: true, message: "Saved." }
}

// Only a match with nothing attached can be deleted, so no obligation or activation loses its match.
export async function deleteFixture(fixtureId: string): Promise<FormState> {
  const org = await orgId()
  const supabase = createAdminClient()
  const [ob, act] = await Promise.all([
    supabase.from("obligations").select("id", { count: "exact", head: true }).eq("fixture_id", fixtureId),
    supabase.from("activations").select("id", { count: "exact", head: true }).eq("fixture_id", fixtureId),
  ])
  const linked = (ob.count ?? 0) + (act.count ?? 0)
  if (linked) return { ok: false, message: `Can't delete: ${linked} obligations or activations are linked to this match.` }
  await supabase.from("fixtures").delete().eq("id", fixtureId).eq("organisation_id", org)
  refresh()
  return { ok: true, message: "Match deleted." }
}
