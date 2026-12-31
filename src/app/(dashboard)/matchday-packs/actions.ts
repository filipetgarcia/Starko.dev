"use server"

import { revalidatePath } from "next/cache"

import type { FormState } from "@/components/action-form"
import { email as readEmail, optStr, str } from "@/lib/form-values"
import { DEFAULT_CHECKLIST, DEFAULT_SCREENS, DEFAULT_SOURCES, getSetup } from "@/lib/matchday"
import { createAdminClient } from "@/lib/supabase/admin"
import { getActionWorkspace } from "@/lib/workspace"

const PLACEMENTS = new Set(["led", "in_bowl", "concourse", "boards", "surface", "kit", "naming", "broadcast", "social", "hospitality", "print", "other"])
const KINDS = new Set(["league", "agency", "partner", "in_house", "advertiser", "club", "other"])

async function org() {
  return (await getActionWorkspace("admin")).organisation!.id
}
const refresh = () => revalidatePath("/matchday-packs")

export async function applyStandardSetup(): Promise<FormState> {
  const orgId = await org()
  const supabase = createAdminClient()
  const current = await getSetup(orgId)
  if (current.screens.length || current.sources.length || current.template.length) {
    return { ok: false, message: "You already have a setup. Edit it below instead." }
  }
  const { data: screens } = await supabase
    .from("screens")
    .insert(DEFAULT_SCREENS.map((s, i) => ({ organisation_id: orgId, ...s, position: i })))
    .select("id, position")
  const byPos = new Map((screens ?? []).map((s) => [s.position, s.id]))
  await supabase.from("content_sources").insert(DEFAULT_SOURCES.map((s, i) => ({ organisation_id: orgId, ...s, position: i })))
  await supabase.from("checklist_templates").insert(
    DEFAULT_CHECKLIST.map((c, i) => ({ organisation_id: orgId, title: c.title, screen_id: c.screen === undefined ? null : byPos.get(c.screen) ?? null, position: i }))
  )
  refresh()
  return { ok: true, message: "Standard setup added. Rename anything to match your club." }
}

export async function saveScreen(screenId: string | null, _prev: FormState, fd: FormData): Promise<FormState> {
  const orgId = await org()
  const name = str(fd, "name", 80)
  if (!name) return { ok: false, message: "Name the screen." }
  const em = readEmail(fd, "supplier_email")
  if (!em.ok) return { ok: false, message: "The supplier email doesn't look right." }
  const placement = str(fd, "placement", 20)
  const row = {
    name,
    placement: PLACEMENTS.has(placement) ? placement : "other",
    supplier_name: optStr(fd, "supplier_name", 80),
    supplier_email: em.value,
  }
  const supabase = createAdminClient()
  if (screenId) await supabase.from("screens").update(row).eq("id", screenId).eq("organisation_id", orgId)
  else {
    const { count } = await supabase.from("screens").select("id", { count: "exact", head: true }).eq("organisation_id", orgId)
    await supabase.from("screens").insert({ organisation_id: orgId, ...row, position: count ?? 0 })
  }
  refresh()
  return { ok: true, message: "Saved." }
}

export async function deleteScreen(screenId: string): Promise<FormState> {
  const orgId = await org()
  const supabase = createAdminClient()
  const { count } = await supabase.from("match_content").select("id", { count: "exact", head: true }).eq("screen_id", screenId)
  if (count) return { ok: false, message: `It's used on ${count} sheet lines, so it can't be removed. Rename it instead.` }
  await supabase.from("screens").delete().eq("id", screenId).eq("organisation_id", orgId)
  refresh()
  return { ok: true, message: "Removed." }
}

export async function saveSource(sourceId: string | null, _prev: FormState, fd: FormData): Promise<FormState> {
  const orgId = await org()
  const name = str(fd, "name", 80)
  if (!name) return { ok: false, message: "Name it, e.g. the league or the agency." }
  const kind = str(fd, "kind", 20)
  const partnerId = str(fd, "partner_id", 40) || null
  const supabase = createAdminClient()
  if (partnerId) {
    const { data } = await supabase.from("partners").select("id").eq("id", partnerId).eq("organisation_id", orgId).maybeSingle()
    if (!data) return { ok: false, message: "Choose a partner from the list." }
  }
  const row = { name, kind: KINDS.has(kind) ? kind : "other", partner_id: partnerId }
  if (sourceId) await supabase.from("content_sources").update(row).eq("id", sourceId).eq("organisation_id", orgId)
  else {
    const { count } = await supabase.from("content_sources").select("id", { count: "exact", head: true }).eq("organisation_id", orgId)
    await supabase.from("content_sources").insert({ organisation_id: orgId, ...row, position: count ?? 0 })
  }
  refresh()
  return { ok: true, message: "Saved." }
}

export async function deleteSource(sourceId: string): Promise<FormState> {
  const orgId = await org()
  await createAdminClient().from("content_sources").delete().eq("id", sourceId).eq("organisation_id", orgId)
  refresh()
  return { ok: true, message: "Removed. Sheet lines from it are kept, without a group." }
}

export async function addTemplateItem(_prev: FormState, fd: FormData): Promise<FormState> {
  const orgId = await org()
  const title = str(fd, "title", 200)
  if (!title) return { ok: false, message: "Describe the task." }
  const screenId = str(fd, "screen_id", 40) || null
  const supabase = createAdminClient()
  if (screenId) {
    const { data } = await supabase.from("screens").select("id").eq("id", screenId).eq("organisation_id", orgId).maybeSingle()
    if (!data) return { ok: false, message: "Choose a screen from the list." }
  }
  const { count } = await supabase.from("checklist_templates").select("id", { count: "exact", head: true }).eq("organisation_id", orgId)
  await supabase.from("checklist_templates").insert({ organisation_id: orgId, title, screen_id: screenId, position: count ?? 0 })
  refresh()
  return { ok: true, message: "Added. New sheets will include it." }
}

export async function deleteTemplateItem(itemId: string): Promise<FormState> {
  const orgId = await org()
  await createAdminClient().from("checklist_templates").delete().eq("id", itemId).eq("organisation_id", orgId)
  refresh()
  return { ok: true, message: "Removed from future sheets." }
}
