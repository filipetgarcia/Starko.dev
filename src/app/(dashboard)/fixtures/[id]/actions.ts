"use server"

import { revalidatePath } from "next/cache"

import type { FormState } from "@/components/action-form"
import { optStr, str } from "@/lib/form-values"
import { pullDeliverables, startSheet } from "@/lib/matchday"
import { createAdminClient } from "@/lib/supabase/admin"
import { getActionWorkspace } from "@/lib/workspace"

async function ctx() {
  const w = await getActionWorkspace()
  return { org: w.organisation!.id, who: w.displayName }
}

const refresh = (fixtureId: string) => {
  revalidatePath(`/fixtures/${fixtureId}`)
  revalidatePath(`/print/match/${fixtureId}`)
  revalidatePath("/fixtures")
}

export async function startMatchSheet(fixtureId: string): Promise<FormState> {
  const { org } = await ctx()
  const r = await startSheet(org, fixtureId)
  refresh(fixtureId)
  revalidatePath("/obligations")
  const parts = [
    r.from ? `${r.carried} lines carried over from the ${r.from} match` : "Started from a blank sheet",
    r.added ? `${r.added} partner deliverables added` : "",
  ].filter(Boolean)
  return { ok: true, message: `${parts.join(", ")}.` }
}

export async function refreshDeliverables(fixtureId: string): Promise<FormState> {
  const { org } = await ctx()
  const added = await pullDeliverables(org, fixtureId)
  refresh(fixtureId)
  return { ok: true, message: added ? `${added} new deliverables added to the sheet.` : "The sheet already has every deliverable for this match." }
}

async function itemInOrg(org: string, id: string) {
  const { data } = await createAdminClient()
    .from("match_content")
    .select("id, fixture_id, checked_at, obligation_id")
    .eq("id", id)
    .eq("organisation_id", org)
    .maybeSingle()
  return data
}

// Ticked = artwork received and checked (struck through on the sheet).
export async function toggleChecked(itemId: string) {
  const { org, who } = await ctx()
  const item = await itemInOrg(org, itemId)
  if (!item) return
  const supabase = createAdminClient()
  const checking = !item.checked_at
  await supabase
    .from("match_content")
    .update({ checked_at: checking ? new Date().toISOString() : null, checked_by: checking ? who : null })
    .eq("id", itemId)
  // The matching deliverable is now in hand.
  if (checking && item.obligation_id) {
    await supabase.from("obligations").update({ status: "in_progress" }).eq("id", item.obligation_id).eq("status", "open")
    revalidatePath("/obligations")
  }
  refresh(item.fixture_id)
}

export async function setItemState(itemId: string, state: "new" | "running" | "removing") {
  const { org } = await ctx()
  const item = await itemInOrg(org, itemId)
  if (!item) return
  await createAdminClient().from("match_content").update({ state }).eq("id", itemId)
  refresh(item.fixture_id)
}

export async function deleteSheetItem(itemId: string) {
  const { org } = await ctx()
  const item = await itemInOrg(org, itemId)
  if (!item) return
  await createAdminClient().from("match_content").delete().eq("id", itemId)
  refresh(item.fixture_id)
}

export async function addSheetItem(fixtureId: string, _prev: FormState, fd: FormData): Promise<FormState> {
  const { org } = await ctx()
  const supabase = createAdminClient()
  const screenId = str(fd, "screen_id", 40)
  const sourceId = str(fd, "source_id", 40) || null
  const title = str(fd, "title", 200)
  if (!title) return { ok: false, message: "What's the content? e.g. a partner or campaign name." }
  const [{ data: fixture }, { data: screen }, source] = await Promise.all([
    supabase.from("fixtures").select("id").eq("id", fixtureId).eq("organisation_id", org).maybeSingle(),
    supabase.from("screens").select("id").eq("id", screenId).eq("organisation_id", org).maybeSingle(),
    sourceId ? supabase.from("content_sources").select("id").eq("id", sourceId).eq("organisation_id", org).maybeSingle() : null,
  ])
  if (!fixture || !screen) return { ok: false, message: "Choose a screen." }
  if (sourceId && !source?.data) return { ok: false, message: "Choose who it's from." }
  const { count } = await supabase.from("match_content").select("id", { count: "exact", head: true }).eq("fixture_id", fixtureId)
  const { error } = await supabase.from("match_content").insert({
    organisation_id: org,
    fixture_id: fixtureId,
    screen_id: screenId,
    source_id: sourceId,
    subgroup: optStr(fd, "subgroup", 80),
    title,
    note: optStr(fd, "note", 200),
    state: "new",
    position: count ?? 0,
  })
  if (error) return { ok: false, message: "Couldn't add it. Try again." }
  refresh(fixtureId)
  return { ok: true, message: `Added ${title} as new.` }
}

export async function toggleChecklist(itemId: string) {
  const { org, who } = await ctx()
  const supabase = createAdminClient()
  const { data } = await supabase.from("match_checklist").select("id, fixture_id, done_at").eq("id", itemId).eq("organisation_id", org).maybeSingle()
  if (!data) return
  const done = !data.done_at
  await supabase
    .from("match_checklist")
    .update({ done_at: done ? new Date().toISOString() : null, done_by: done ? who : null })
    .eq("id", itemId)
  refresh(data.fixture_id)
}

export async function addChecklistItem(fixtureId: string, _prev: FormState, fd: FormData): Promise<FormState> {
  const { org } = await ctx()
  const title = str(fd, "title", 200)
  if (!title) return { ok: false, message: "Describe the task." }
  const supabase = createAdminClient()
  const { data: fixture } = await supabase.from("fixtures").select("id").eq("id", fixtureId).eq("organisation_id", org).maybeSingle()
  if (!fixture) return { ok: false, message: "That match no longer exists." }
  const { count } = await supabase.from("match_checklist").select("id", { count: "exact", head: true }).eq("fixture_id", fixtureId)
  await supabase.from("match_checklist").insert({ organisation_id: org, fixture_id: fixtureId, title, position: count ?? 0 })
  refresh(fixtureId)
  return { ok: true, message: "Added to this match's checklist." }
}

export async function saveMatchDetails(fixtureId: string, _prev: FormState, fd: FormData): Promise<FormState> {
  const { org } = await ctx()
  const supabase = createAdminClient()
  const ids = [str(fd, "matchday_sponsor_id", 40), str(fd, "match_ball_sponsor_id", 40)].filter(Boolean)
  if (ids.length) {
    const { data } = await supabase.from("partners").select("id").eq("organisation_id", org).in("id", ids)
    if ((data ?? []).length !== new Set(ids).size) return { ok: false, message: "Choose partners from the list." }
  }
  const { error } = await supabase
    .from("fixtures")
    .update({
      matchday_sponsor_id: str(fd, "matchday_sponsor_id", 40) || null,
      match_ball_sponsor_id: str(fd, "match_ball_sponsor_id", 40) || null,
      sheet_notes: optStr(fd, "sheet_notes", 4000),
    })
    .eq("id", fixtureId)
    .eq("organisation_id", org)
  if (error) return { ok: false, message: "Couldn't save." }
  refresh(fixtureId)
  return { ok: true, message: "Saved." }
}
