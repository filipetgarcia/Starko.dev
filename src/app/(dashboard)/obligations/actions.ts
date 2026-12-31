"use server"

import { logActivity } from "@/lib/activity"
import { revalidatePath } from "next/cache"

import type { FormState } from "@/components/action-form"
import type { ConfirmInput, ConfirmResult, PrepareResult } from "@/components/file-uploader"
import type { LinkFormState } from "@/components/link-form"
import { isoDate, optStr, str } from "@/lib/form-values"
import { checkLink } from "@/lib/links"
import { MAX_UPLOAD_BYTES, PROOF_ACCEPTED } from "@/lib/specs"
import { safeFileName, signedUploadUrl, statObject } from "@/lib/storage"
import { createAdminClient } from "@/lib/supabase/admin"
import { getActionWorkspace } from "@/lib/workspace"

const PLACEMENTS = new Set(["led", "in_bowl", "concourse", "boards", "surface", "kit", "naming", "broadcast", "social", "hospitality", "print", "other"])

async function ctx() {
  const w = await getActionWorkspace()
  if (!w.organisation) throw new Error("No workspace")
  return { org: w.organisation.id, user: w.displayName }
}

async function obligationInOrg(org: string, id: string) {
  const { data } = await createAdminClient()
    .from("obligations")
    .select("id, partner_id, title")
    .eq("id", id)
    .eq("organisation_id", org)
    .maybeSingle()
  return data
}

function refresh(partnerId?: string | null) {
  for (const p of ["/obligations", "/overview", "/proof", "/fixtures", "/partners"]) revalidatePath(p)
  if (partnerId) revalidatePath(`/partners/${partnerId}`)
}

async function readObligation(org: string, formData: FormData) {
  const supabase = createAdminClient()
  const partnerId = str(formData, "partnerId", 40) || null
  const fixtureId = str(formData, "fixtureId", 40) || null
  const placement = str(formData, "placement", 20)
  const [partner, fixture] = await Promise.all([
    partnerId ? supabase.from("partners").select("id").eq("id", partnerId).eq("organisation_id", org).maybeSingle() : null,
    fixtureId ? supabase.from("fixtures").select("id, kickoff").eq("id", fixtureId).eq("organisation_id", org).maybeSingle() : null,
  ])
  if (partnerId && !partner?.data) return { error: "Choose a partner from the list." }
  if (fixtureId && !fixture?.data) return { error: "Choose a match from the list." }
  const due = isoDate(formData, "due_date") ?? fixture?.data?.kickoff.slice(0, 10) ?? null
  const title = str(formData, "title", 200)
  if (!title) return { error: "Describe the deliverable, e.g. LED rotation 2 × 30 seconds." }
  if (!due) return { error: "Set a due date, or pick a match." }
  return {
    row: {
      partner_id: partnerId,
      fixture_id: fixtureId,
      title,
      placement: PLACEMENTS.has(placement) ? placement : "other",
      source: formData.get("source") === "league" ? "league" : "contract",
      requires_asset: formData.get("requires_asset") === "on",
      due_date: due,
      notes: optStr(formData, "notes", 1000),
    },
  }
}

export async function createObligation(_prev: FormState, formData: FormData): Promise<FormState> {
  const { org } = await ctx()
  const read = await readObligation(org, formData)
  if ("error" in read) return { ok: false, message: read.error! }
  const { error } = await createAdminClient().from("obligations").insert({ organisation_id: org, ...read.row })
  if (error) return { ok: false, message: "Couldn't add it. Please try again." }
  refresh(read.row.partner_id)
  return { ok: true, message: "Added." }
}

export async function updateObligation(id: string, _prev: FormState, formData: FormData): Promise<FormState> {
  const { org } = await ctx()
  const existing = await obligationInOrg(org, id)
  if (!existing) return { ok: false, message: "That item no longer exists." }
  const read = await readObligation(org, formData)
  if ("error" in read) return { ok: false, message: read.error! }
  const { error } = await createAdminClient().from("obligations").update(read.row).eq("id", id)
  if (error) return { ok: false, message: "Couldn't save the changes." }
  refresh(existing.partner_id)
  refresh(read.row.partner_id)
  return { ok: true, message: "Saved." }
}

export async function setObligationStatus(formData: FormData) {
  const { org, user } = await ctx()
  const id = String(formData.get("obligationId") ?? "")
  const status = String(formData.get("status") ?? "")
  if (!["open", "in_progress", "delivered"].includes(status)) return
  const existing = await obligationInOrg(org, id)
  if (!existing) return
  await createAdminClient()
    .from("obligations")
    .update({ status, delivered_at: status === "delivered" ? new Date().toISOString() : null })
    .eq("id", id)
  const { data: ob } = await createAdminClient().from("obligations").select("title, fixtures(opponent)").eq("id", id).maybeSingle()
  const vs = (ob?.fixtures as unknown as { opponent: string } | null)?.opponent
  await logActivity({
    org,
    actor: user,
    action: `obligation.${status}`,
    entity: "obligation",
    entityId: id,
    partnerId: existing.partner_id,
    summary: `Set "${ob?.title ?? "deliverable"}"${vs ? ` (vs ${vs})` : ""} to ${status === "in_progress" ? "in progress" : status}`,
  })
  refresh(existing.partner_id)
}

async function markDelivered(id: string) {
  await createAdminClient()
    .from("obligations")
    .update({ status: "delivered", delivered_at: new Date().toISOString() })
    .eq("id", id)
}

// Proof as a file: a photo, video, PDF report or a playout log spreadsheet.
export async function prepareProofUpload(obligationId: string, file: { name: string; type: string; size: number }): Promise<PrepareResult> {
  const { org } = await ctx()
  if (!(await obligationInOrg(org, obligationId))) return { ok: false, error: "That item no longer exists." }
  if (!PROOF_ACCEPTED.includes(file.type)) return { ok: false, error: "Use a photo, video, PDF, CSV or Excel file." }
  if (file.size > MAX_UPLOAD_BYTES) return { ok: false, error: "That file is over 50 MB. Add it as a link instead." }
  const signed = await signedUploadUrl(`${org}/proof/${obligationId}/${Date.now()}-${safeFileName(file.name)}`)
  if (!signed) return { ok: false, error: "Couldn't start the upload. Please try again." }
  return { ok: true, path: signed.path, uploadToken: signed.token }
}

export async function confirmProofUpload(obligationId: string, input: ConfirmInput): Promise<ConfirmResult> {
  const { org, user } = await ctx()
  const obligation = await obligationInOrg(org, obligationId)
  if (!obligation) return { ok: false, error: "That item no longer exists." }
  if (!input.path.startsWith(`${org}/proof/${obligationId}/`)) return { ok: false, error: "Upload didn't match this item." }
  const stored = await statObject(input.path)
  if (!stored) return { ok: false, error: "The file didn't arrive. Please try again." }
  const { error } = await createAdminClient().from("proof").insert({
    organisation_id: org,
    obligation_id: obligationId,
    title: obligation.title,
    file_path: input.path,
    file_name: input.fileName.slice(0, 200),
    mime_type: stored.mimeType,
    size_bytes: stored.sizeBytes,
    note: input.note?.trim().slice(0, 1000) || null,
    added_by: user,
  })
  if (error) return { ok: false, error: "Couldn't save the proof. Please try again." }
  await markDelivered(obligationId)
  refresh(obligation.partner_id)
  return { ok: true, message: "Proof added and marked delivered. The partner can see it in their hub." }
}

// Proof as a link, e.g. a playout report kept in SharePoint.
export async function addProofLink(obligationId: string, _prev: LinkFormState, formData: FormData): Promise<LinkFormState> {
  const { org, user } = await ctx()
  const obligation = await obligationInOrg(org, obligationId)
  if (!obligation) return { ok: false, message: "That item no longer exists." }
  const link = checkLink(String(formData.get("url") ?? ""))
  if (!link.ok) return { ok: false, message: link.error }
  const { error } = await createAdminClient().from("proof").insert({
    organisation_id: org,
    obligation_id: obligationId,
    title: obligation.title,
    external_url: link.url,
    external_provider: link.provider,
    note: str(formData, "note", 1000) || null,
    added_by: user,
  })
  if (error) return { ok: false, message: "Couldn't save the link. Please try again." }
  await markDelivered(obligationId)
  refresh(obligation.partner_id)
  return { ok: true, message: link.warning ? `Added and marked delivered. ${link.warning}` : "Added and marked delivered." }
}
