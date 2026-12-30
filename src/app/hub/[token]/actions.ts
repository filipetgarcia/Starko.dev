"use server"

import { revalidatePath } from "next/cache"

import type { ConfirmInput, ConfirmResult, PrepareResult } from "@/components/file-uploader"
import type { LinkFormState } from "@/components/link-form"
import { recordAsset, recordLinkAsset } from "@/lib/assets"
import { getAllocations } from "@/lib/partners"
import { ALL_ACCEPTED, MAX_UPLOAD_BYTES } from "@/lib/specs"
import { safeFileName, signedUploadUrl } from "@/lib/storage"
import { createAdminClient } from "@/lib/supabase/admin"
import { getLinkContext } from "@/lib/upload-links"

export type HubFormState = { ok: boolean; message: string } | null

async function ctxFor(token: string) {
  const result = await getLinkContext(token)
  return result.ok ? result.ctx : null
}

function refresh(token: string, partnerId: string) {
  revalidatePath(`/hub/${token}`)
  revalidatePath(`/partners/${partnerId}`)
  revalidatePath("/partners")
  revalidatePath("/assets")
  revalidatePath("/proof")
  revalidatePath("/activations")
}

export async function requestAllocation(token: string, _prev: HubFormState, formData: FormData): Promise<HubFormState> {
  const ctx = await ctxFor(token)
  if (!ctx) return { ok: false, message: "This hub link is no longer active." }

  const allocationId = String(formData.get("allocationId") ?? "")
  const fixtureId = String(formData.get("fixtureId") ?? "") || null
  const quantity = Math.floor(Number(formData.get("quantity")))
  const note = String(formData.get("note") ?? "").trim().slice(0, 500) || null
  if (!Number.isFinite(quantity) || quantity < 1) return { ok: false, message: "Enter how many you need." }

  const allocation = (await getAllocations(ctx.organisation.id, ctx.partner.id)).find((a) => a.id === allocationId)
  if (!allocation) return { ok: false, message: "Choose what you're requesting." }
  if (quantity > allocation.remaining)
    return { ok: false, message: `Only ${allocation.remaining} ${allocation.label.toLowerCase()} left this season.` }

  if (fixtureId) {
    const { data: fixture } = await createAdminClient()
      .from("fixtures")
      .select("id")
      .eq("id", fixtureId)
      .eq("organisation_id", ctx.organisation.id)
      .maybeSingle()
    if (!fixture) return { ok: false, message: "Choose a match." }
  }

  const { error } = await createAdminClient().from("allocation_requests").insert({
    organisation_id: ctx.organisation.id,
    allocation_id: allocation.id,
    partner_id: ctx.partner.id,
    fixture_id: fixtureId,
    quantity,
    note,
    requested_by: "partner",
  })
  if (error) return { ok: false, message: "Couldn't send the request. Please try again." }

  refresh(token, ctx.partner.id)
  return { ok: true, message: `Requested ${quantity} × ${allocation.label}. ${ctx.organisation.name} will confirm shortly.` }
}

export async function reviewProof(token: string, formData: FormData) {
  const ctx = await ctxFor(token)
  if (!ctx) return
  const decision = String(formData.get("decision"))
  if (!["approved", "queried"].includes(decision)) return
  const proofId = String(formData.get("proofId") ?? "")
  const comment = String(formData.get("comment") ?? "").trim().slice(0, 1000) || null

  const supabase = createAdminClient()
  const { data: proof } = await supabase
    .from("proof")
    .select("id, obligations!inner(partner_id)")
    .eq("id", proofId)
    .eq("organisation_id", ctx.organisation.id)
    .eq("obligations.partner_id", ctx.partner.id)
    .maybeSingle()
  if (!proof) return

  await supabase
    .from("proof")
    .update({ partner_status: decision, partner_comment: decision === "queried" ? comment : null, reviewed_at: new Date().toISOString() })
    .eq("id", proofId)
  refresh(token, ctx.partner.id)
}

export async function completePartnerStep(token: string, formData: FormData) {
  const ctx = await ctxFor(token)
  if (!ctx) return
  const stepId = String(formData.get("stepId") ?? "")
  const undo = formData.get("undo") === "1"
  const supabase = createAdminClient()
  const { data: step } = await supabase
    .from("activation_steps")
    .select("id, activations!inner(id, partner_id)")
    .eq("id", stepId)
    .eq("organisation_id", ctx.organisation.id)
    .eq("owner", "partner")
    .eq("activations.partner_id", ctx.partner.id)
    .maybeSingle()
  if (!step) return
  await supabase
    .from("activation_steps")
    .update(undo ? { done_at: null, done_by: null } : { done_at: new Date().toISOString(), done_by: ctx.partner.name })
    .eq("id", stepId)
  // Keep the plan's status in step with its checklist
  const activationId = (step.activations as unknown as { id?: string } | null)?.id
  if (activationId) {
    const { data: steps } = await supabase.from("activation_steps").select("done_at").eq("activation_id", activationId)
    const done = (steps ?? []).filter((s) => s.done_at).length
    const status = steps?.length && done === steps.length ? "done" : done > 0 ? "in_progress" : "planned"
    await supabase.from("activations").update({ status }).eq("id", activationId).neq("status", "cancelled")
  }
  refresh(token, ctx.partner.id)
}

// Partner uploads into their own library: a brand-new asset, or a new version of a live one.
export async function prepareHubUpload(token: string, file: { name: string; type: string; size: number }): Promise<PrepareResult> {
  const ctx = await ctxFor(token)
  if (!ctx) return { ok: false, error: "This hub link is no longer active." }
  if (!ALL_ACCEPTED.includes(file.type)) return { ok: false, error: "Use a PNG, JPG, WebP, MP4, MOV or PDF file." }
  if (file.size > MAX_UPLOAD_BYTES) return { ok: false, error: "That file is over 50 MB. Please send a compressed version." }
  const signed = await signedUploadUrl(`${ctx.organisation.id}/${ctx.partner.id}/library/${Date.now()}-${safeFileName(file.name)}`)
  if (!signed) return { ok: false, error: "Couldn't start the upload. Please try again." }
  return { ok: true, path: signed.path, uploadToken: signed.token }
}

export async function confirmHubUpload(token: string, replacesAssetId: string | null, input: ConfirmInput): Promise<ConfirmResult> {
  const ctx = await ctxFor(token)
  if (!ctx) return { ok: false, error: "This hub link is no longer active." }
  if (!input.path.startsWith(`${ctx.organisation.id}/${ctx.partner.id}/library/`)) return { ok: false, error: "Upload didn't match." }
  const result = await recordAsset({
    organisationId: ctx.organisation.id,
    partnerId: ctx.partner.id,
    path: input.path,
    fileName: input.fileName,
    uploadedBy: "partner",
    uploadLinkId: ctx.link.id,
    title: input.title,
    kind: input.kind,
    replacesAssetId,
    width: input.width,
    height: input.height,
    note: input.note,
  })
  if (!result.ok) return result
  refresh(token, ctx.partner.id)
  if (result.spec.status === "failed" && result.spec.notes.length)
    return { ok: true, message: `Received, but it doesn't meet the spec: ${result.spec.notes.join(" ")}` }
  return { ok: true, message: result.replaced ? "New version received. The club can see it now." : "Received. Thank you." }
}

export async function addHubLink(
  token: string,
  replacesAssetId: string | null,
  _prev: LinkFormState,
  formData: FormData
): Promise<LinkFormState> {
  const ctx = await ctxFor(token)
  if (!ctx) return { ok: false, message: "This hub link is no longer active." }
  const result = await recordLinkAsset({
    organisationId: ctx.organisation.id,
    partnerId: ctx.partner.id,
    url: String(formData.get("url") ?? ""),
    uploadedBy: "partner",
    uploadLinkId: ctx.link.id,
    title: String(formData.get("title") ?? ""),
    kind: String(formData.get("kind") ?? ""),
    note: String(formData.get("note") ?? ""),
    replacesAssetId,
  })
  if (!result.ok) return { ok: false, message: result.error }
  refresh(token, ctx.partner.id)
  const base = result.replaced ? "New version received. The club can see it now." : "Link received. Thank you."
  return { ok: true, message: result.warning ? `${base} ${result.warning}` : base }
}
