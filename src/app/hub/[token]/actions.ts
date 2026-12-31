"use server"

import { revalidatePath } from "next/cache"
import { after } from "next/server"

import type { ConfirmInput, ConfirmResult, PrepareResult } from "@/components/file-uploader"
import type { LinkFormState } from "@/components/link-form"
import { recordAsset, recordLinkAsset } from "@/lib/assets"
import { logActivity } from "@/lib/activity"
import { alertNewRequest } from "@/lib/alerts"
import { cutoffFor, parseGuestLines } from "@/lib/hospitality"
import { getAllocations } from "@/lib/partners"
import { ALL_ACCEPTED, MAX_UPLOAD_BYTES } from "@/lib/specs"
import { safeFileName, signedUploadUrl } from "@/lib/storage"
import { createAdminClient } from "@/lib/supabase/admin"
import { getLinkContext } from "@/lib/upload-links"
import { translate, type Key } from "@/lib/i18n"
import { isLang } from "@/lib/tz"

export type HubFormState = { ok: boolean; message: string } | null

async function ctxFor(token: string) {
  const result = await getLinkContext(token)
  return result.ok ? result.ctx : null
}

// Messages in the partner's own language.
function say(ctx: { partner: { language?: string } } | null, key: Key, vars?: Record<string, string | number>) {
  const lang = ctx?.partner.language
  return translate(isLang(lang) ? lang : "en", key, vars)
}

// Partners act through their hub link, so the log names the partner company.
function partnerLog(ctx: NonNullable<Awaited<ReturnType<typeof ctxFor>>>, action: string, entity: string, summary: string, entityId?: string) {
  return logActivity({ org: ctx.organisation.id, actor: ctx.partner.name, actorKind: "partner", action, entity, entityId, partnerId: ctx.partner.id, summary })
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
  if (!ctx) return { ok: false, message: say(null, "msg.inactive") }

  const allocationId = String(formData.get("allocationId") ?? "")
  const fixtureId = String(formData.get("fixtureId") ?? "") || null
  const quantity = Math.floor(Number(formData.get("quantity")))
  const note = String(formData.get("note") ?? "").trim().slice(0, 500) || null
  if (!Number.isFinite(quantity) || quantity < 1) return { ok: false, message: say(ctx, "msg.howMany") }

  const allocation = (await getAllocations(ctx.organisation.id, ctx.partner.id)).find((a) => a.id === allocationId)
  if (!allocation) return { ok: false, message: say(ctx, "msg.chooseWhat") }
  if (quantity > allocation.remaining)
    return { ok: false, message: say(ctx, "msg.onlyLeft", { n: allocation.remaining, label: allocation.label.toLowerCase() }) }

  if (fixtureId) {
    const { data: fixture } = await createAdminClient()
      .from("fixtures")
      .select("id")
      .eq("id", fixtureId)
      .eq("organisation_id", ctx.organisation.id)
      .maybeSingle()
    if (!fixture) return { ok: false, message: say(ctx, "msg.chooseMatch") }
  }

  const { data: created, error } = await createAdminClient()
    .from("allocation_requests")
    .insert({
      organisation_id: ctx.organisation.id,
      allocation_id: allocation.id,
      partner_id: ctx.partner.id,
      fixture_id: fixtureId,
      quantity,
      note,
      requested_by: "partner",
      channel: "hub",
      raised_by: ctx.partner.name,
    })
    .select("id")
    .single()
  if (error || !created) return { ok: false, message: say(ctx, "msg.requestFailed") }
  const orgId = ctx.organisation.id
  after(() => alertNewRequest(orgId, created.id))
  await partnerLog(ctx, "request.created", "request", `Requested ${quantity} × ${allocation.label}${note ? `: "${note}"` : ""}`)

  refresh(token, ctx.partner.id)
  return { ok: true, message: say(ctx, "msg.requested", { n: quantity, label: allocation.label, club: ctx.organisation.name }) }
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
  await partnerLog(ctx, `proof.${decision}`, "proof", decision === "approved" ? "Signed off proof of delivery" : `Queried proof of delivery${comment ? `: "${comment}"` : ""}`, proofId)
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
  await partnerLog(ctx, "asset.uploaded", "asset", `${result.replaced ? "Uploaded a new version of" : "Uploaded"} ${input.title || input.fileName}${result.spec.status === "failed" ? " (didn't meet the spec)" : ""}`)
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
  await partnerLog(ctx, "asset.linked", "asset", `Shared a link: ${String(formData.get("title") ?? "") || "artwork"}`)
  refresh(token, ctx.partner.id)
  const base = result.replaced ? "New version received. The club can see it now." : "Link received. Thank you."
  return { ok: true, message: result.warning ? `${base} ${result.warning}` : base }
}

// ── Guest names ─────────────────────────────────────────────

async function guestRequest(ctx: NonNullable<Awaited<ReturnType<typeof ctxFor>>>, requestId: string) {
  const supabase = createAdminClient()
  const [{ data: req }, { data: org }] = await Promise.all([
    supabase
      .from("allocation_requests")
      .select("id, quantity, status, fixture_id, fixtures(kickoff), allocations(guests_per_unit), guests(id)")
      .eq("id", requestId)
      .eq("organisation_id", ctx.organisation.id)
      .eq("partner_id", ctx.partner.id)
      .maybeSingle(),
    supabase.from("organisations").select("guest_cutoff_hours").eq("id", ctx.organisation.id).single(),
  ])
  if (!req || !req.fixture_id || req.status === "declined") return { error: "That booking isn't available." as const }
  const kickoff = (req.fixtures as unknown as { kickoff: string } | null)?.kickoff
  if (kickoff && cutoffFor(kickoff, org?.guest_cutoff_hours ?? 48) < new Date())
    return { error: `Names for this match are closed. Please contact ${ctx.organisation.name} for changes.` as const }
  return { req }
}

export async function addHubGuests(token: string, requestId: string, _prev: HubFormState, formData: FormData): Promise<HubFormState> {
  const ctx = await ctxFor(token)
  if (!ctx) return { ok: false, message: say(null, "msg.inactive") }
  const found = await guestRequest(ctx, requestId)
  if ("error" in found) return { ok: false, message: found.error! }
  const { req } = found
  const lines = parseGuestLines(String(formData.get("names") ?? "").slice(0, 5000))
  if (!lines.length) return { ok: false, message: say(ctx, "msg.addName") }
  const places = req.quantity * ((req.allocations as unknown as { guests_per_unit: number } | null)?.guests_per_unit ?? 1)
  const free = places - (req.guests as unknown[]).length
  if (lines.length > free)
    return { ok: false, message: free > 0 ? say(ctx, "msg.placesLeft", { n: free }) : say(ctx, "msg.allNamed") }
  const { error } = await createAdminClient().from("guests").insert(
    lines.map((g) => ({
      organisation_id: ctx.organisation.id,
      request_id: req.id,
      partner_id: ctx.partner.id,
      fixture_id: req.fixture_id,
      name: g.name,
      email: g.email,
      dietary: g.dietary,
      added_by: "partner",
    }))
  )
  if (error) return { ok: false, message: say(ctx, "msg.namesFailed") }
  await partnerLog(ctx, "guest.added", "guest", `Named ${lines.length} ${lines.length === 1 ? "guest" : "guests"}: ${lines.map((l) => l.name).join(", ")}`, req.id)
  refresh(token, ctx.partner.id)
  revalidatePath("/hospitality")
  return { ok: true, message: say(ctx, "msg.guestsAdded", { n: lines.length }) }
}

export async function removeHubGuest(token: string, guestId: string) {
  const ctx = await ctxFor(token)
  if (!ctx) return
  const supabase = createAdminClient()
  const { data: guest } = await supabase
    .from("guests")
    .select("id, request_id")
    .eq("id", guestId)
    .eq("organisation_id", ctx.organisation.id)
    .eq("partner_id", ctx.partner.id)
    .maybeSingle()
  if (!guest) return
  const found = await guestRequest(ctx, guest.request_id)
  if ("error" in found) return
  const { data: removed } = await supabase.from("guests").delete().eq("id", guestId).select("name").maybeSingle()
  if (removed) await partnerLog(ctx, "guest.removed", "guest", `Removed guest ${removed.name}`, guest.request_id)
  refresh(token, ctx.partner.id)
  revalidatePath("/hospitality")
}
