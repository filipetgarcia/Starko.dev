"use server"

import { isLang } from "@/lib/tz"
import { revalidatePath } from "next/cache"
import { after } from "next/server"
import { redirect } from "next/navigation"

import type { ConfirmInput, ConfirmResult, PrepareResult } from "@/components/file-uploader"
import type { LinkFormState } from "@/components/link-form"
import { logActivity } from "@/lib/activity"
import { alertNewRequest, alertRequestDecision } from "@/lib/alerts"
import { recordAsset, recordLinkAsset, setLifecycle } from "@/lib/assets"
import { getAllocations } from "@/lib/partners"
import { email, isoDate, optStr, str } from "@/lib/form-values"
import { ALL_ACCEPTED, MAX_UPLOAD_BYTES } from "@/lib/specs"
import { safeFileName, signedUploadUrl } from "@/lib/storage"
import { createAdminClient } from "@/lib/supabase/admin"
import { getActionWorkspace } from "@/lib/workspace"

async function orgId() {
  const workspace = await getActionWorkspace()
  const id = workspace.organisation?.id
  if (!id) throw new Error("No workspace")
  return id
}

async function ctxW() {
  const w = await getActionWorkspace()
  if (!w.organisation) throw new Error("No workspace")
  return { org: w.organisation.id, who: w.displayName }
}

async function ownsPartner(org: string, partnerId: string) {
  const { data } = await createAdminClient()
    .from("partners")
    .select("id")
    .eq("id", partnerId)
    .eq("organisation_id", org)
    .maybeSingle()
  return Boolean(data)
}

function refresh(partnerId?: string) {
  revalidatePath("/assets")
  revalidatePath("/partners")
  revalidatePath("/overview")
  if (partnerId) revalidatePath(`/partners/${partnerId}`)
}

export async function archiveAsset(formData: FormData) {
  const org = await orgId()
  await setLifecycle(org, String(formData.get("assetId")), "archived")
  refresh(String(formData.get("partnerId") ?? "") || undefined)
}

export async function restoreAsset(formData: FormData) {
  const org = await orgId()
  await setLifecycle(org, String(formData.get("assetId")), "live")
  refresh(String(formData.get("partnerId") ?? "") || undefined)
}

// Gives a partner a hub link if they don't have a live one, so the club can share it.
export async function ensureHubLink(formData: FormData) {
  const org = await orgId()
  const partnerId = String(formData.get("partnerId") ?? "")
  if (!(await ownsPartner(org, partnerId))) return
  const supabase = createAdminClient()
  const { data: existing } = await supabase
    .from("upload_links")
    .select("id")
    .eq("organisation_id", org)
    .eq("partner_id", partnerId)
    .neq("status", "revoked")
    .gt("expires_at", new Date().toISOString())
    .limit(1)
    .maybeSingle()
  if (!existing) {
    await supabase
      .from("upload_links")
      .insert({ organisation_id: org, partner_id: partnerId, expires_at: new Date(Date.now() + 365 * 86_400_000).toISOString() })
  }
  refresh(partnerId)
  revalidatePath("/upload-links")
}

export async function decideRequest(formData: FormData) {
  const { org, who } = await ctxW()
  const status = String(formData.get("status"))
  if (!["confirmed", "declined"].includes(status)) return
  const { data: req } = await createAdminClient()
    .from("allocation_requests")
    .update({ status, decided_by: who, decided_at: new Date().toISOString() })
    .eq("id", String(formData.get("requestId")))
    .eq("organisation_id", org)
    .select("id, partner_id, quantity, allocations(label), fixtures(opponent)")
    .maybeSingle()
  if (req) {
    const label = (req.allocations as unknown as { label: string } | null)?.label ?? "tickets"
    const vs = (req.fixtures as unknown as { opponent: string } | null)?.opponent
    await logActivity({ org, actor: who, action: `request.${status}`, entity: "request", entityId: req.id, partnerId: req.partner_id, summary: `${status === "confirmed" ? "Confirmed" : "Declined"} ${req.quantity} × ${label}${vs ? ` for ${vs}` : ""}` })
    const id = req.id
    after(() => alertRequestDecision(org, id))
  }
  refresh(String(formData.get("partnerId") ?? "") || undefined)
}

const CHANNELS = new Set(["email", "phone", "in_person", "other"])

// A request the partner made outside Starko (email, phone, in person), logged by the club.
export async function raiseRequest(partnerId: string, _prev: PartnerFormState, formData: FormData): Promise<PartnerFormState> {
  const { org, who } = await ctxW()
  if (!(await ownsPartner(org, partnerId))) return { ok: false, message: "That partner no longer exists." }
  const allocation = (await getAllocations(org, partnerId)).find((a) => a.id === String(formData.get("allocationId") ?? ""))
  if (!allocation) return { ok: false, message: "Choose which allocation it comes from." }
  const quantity = Math.floor(Number(formData.get("quantity")))
  if (!Number.isFinite(quantity) || quantity < 1) return { ok: false, message: "Enter how many." }
  const fixtureId = String(formData.get("fixtureId") ?? "") || null
  if (fixtureId) {
    const { data: fx } = await createAdminClient().from("fixtures").select("id").eq("id", fixtureId).eq("organisation_id", org).maybeSingle()
    if (!fx) return { ok: false, message: "Choose a match." }
  }
  const channel = String(formData.get("channel") ?? "email")
  const confirmNow = formData.get("confirm") === "on"
  const note = String(formData.get("note") ?? "").trim().slice(0, 500) || null
  const { data: created, error } = await createAdminClient()
    .from("allocation_requests")
    .insert({
      organisation_id: org,
      allocation_id: allocation.id,
      partner_id: partnerId,
      fixture_id: fixtureId,
      quantity,
      note,
      requested_by: "club",
      channel: CHANNELS.has(channel) ? channel : "other",
      raised_by: who,
      status: confirmNow ? "confirmed" : "requested",
      decided_by: confirmNow ? who : null,
      decided_at: confirmNow ? new Date().toISOString() : null,
    })
    .select("id")
    .single()
  if (error || !created) return { ok: false, message: "Couldn't save the request. Try again." }
  const how = { email: "by email", phone: "by phone", in_person: "in person", other: "outside Starko" }[channel] ?? "outside Starko"
  await logActivity({
    org,
    actor: who,
    action: confirmNow ? "request.confirmed" : "request.created",
    entity: "request",
    entityId: created.id,
    partnerId,
    summary: `Logged a request made ${how}: ${quantity} × ${allocation.label}${confirmNow ? " (confirmed)" : ""}`,
  })
  after(() => alertNewRequest(org, created.id))
  refresh(partnerId)
  revalidatePath("/hospitality")
  const over = quantity > allocation.remaining ? ` That's ${quantity - allocation.remaining} more than they have left this season.` : ""
  return { ok: true, message: `${confirmNow ? "Confirmed" : "Logged"} ${quantity} × ${allocation.label}.${over}` }
}

export async function addAllocation(formData: FormData) {
  const { org, who } = await ctxW()
  const partnerId = String(formData.get("partnerId") ?? "")
  const label = String(formData.get("label") ?? "").trim()
  const total = Number(formData.get("total"))
  const kind = String(formData.get("kind") ?? "tickets")
  const perUnit = Math.min(100, Math.max(1, Math.round(Number(formData.get("guests_per_unit")) || 1)))
  if (!label || !Number.isFinite(total) || total < 0 || !(await ownsPartner(org, partnerId))) return
  await createAdminClient().from("allocations").insert({ organisation_id: org, partner_id: partnerId, label, total, kind, guests_per_unit: perUnit })
  await logActivity({ org, actor: who, action: "allocation.added", entity: "request", partnerId, summary: `Added an allocation: ${total} × ${label}` })
  refresh(partnerId)
}

// Club-side uploads into a partner's library (optionally replacing an existing asset).
export async function prepareClubUpload(
  partnerId: string,
  file: { name: string; type: string; size: number }
): Promise<PrepareResult> {
  const org = await orgId()
  if (!(await ownsPartner(org, partnerId))) return { ok: false, error: "Unknown partner." }
  if (!ALL_ACCEPTED.includes(file.type)) return { ok: false, error: "Use a PNG, JPG, WebP, MP4, MOV or PDF file." }
  if (file.size > MAX_UPLOAD_BYTES) return { ok: false, error: "That file is over 50 MB." }
  const signed = await signedUploadUrl(`${org}/${partnerId}/library/${Date.now()}-${safeFileName(file.name)}`)
  if (!signed) return { ok: false, error: "Couldn't start the upload. Please try again." }
  return { ok: true, path: signed.path, uploadToken: signed.token }
}

export async function confirmClubUpload(
  partnerId: string,
  replacesAssetId: string | null,
  input: ConfirmInput
): Promise<ConfirmResult> {
  const org = await orgId()
  if (!input.path.startsWith(`${org}/${partnerId}/library/`)) return { ok: false, error: "Upload didn't match this partner." }
  const result = await recordAsset({
    organisationId: org,
    partnerId,
    path: input.path,
    fileName: input.fileName,
    uploadedBy: "club",
    title: input.title,
    kind: input.kind,
    replacesAssetId,
    width: input.width,
    height: input.height,
    note: input.note,
  })
  if (!result.ok) return result
  refresh(partnerId)
  return { ok: true, message: result.replaced ? "New version is live. The old one is in the archive." : "Added to the library." }
}

export async function addClubLink(
  partnerId: string,
  replacesAssetId: string | null,
  _prev: LinkFormState,
  formData: FormData
): Promise<LinkFormState> {
  const org = await orgId()
  if (!(await ownsPartner(org, partnerId))) return { ok: false, message: "Unknown partner." }
  const result = await recordLinkAsset({
    organisationId: org,
    partnerId,
    url: String(formData.get("url") ?? ""),
    uploadedBy: "club",
    title: String(formData.get("title") ?? ""),
    kind: String(formData.get("kind") ?? ""),
    note: String(formData.get("note") ?? ""),
    replacesAssetId,
  })
  if (!result.ok) return { ok: false, message: result.error }
  refresh(partnerId)
  const base = result.replaced ? "New version linked. The old one is in the archive." : "Link added to the library."
  return { ok: true, message: result.warning ? `${base} ${result.warning}` : base }
}

type PartnerFormState = { ok: boolean; message: string } | null

function readPartner(formData: FormData) {
  const name = str(formData, "name", 120)
  const mail = email(formData, "contact_email")
  return {
    name,
    mailOk: mail.ok,
    row: {
      name,
      tier: optStr(formData, "tier", 80),
      category: optStr(formData, "category", 80),
      language: isLang(String(formData.get("language") ?? "")) ? String(formData.get("language")) : "en",
      contact_name: optStr(formData, "contact_name", 120),
      contact_email: mail.ok ? mail.value : null,
      contract_end: isoDate(formData, "contract_end"),
    },
  }
}

export async function createPartner(_prev: PartnerFormState, formData: FormData): Promise<PartnerFormState> {
  const { org, who } = await ctxW()
  const { name, mailOk, row } = readPartner(formData)
  if (!name) return { ok: false, message: "Give the partner a name." }
  if (!mailOk) return { ok: false, message: "That email address doesn't look right." }
  const supabase = createAdminClient()
  const { data: existing } = await supabase.from("partners").select("id").eq("organisation_id", org).ilike("name", name).maybeSingle()
  if (existing) return { ok: false, message: `${name} is already a partner.` }
  const { data, error } = await supabase.from("partners").insert({ organisation_id: org, ...row }).select("id").single()
  if (error || !data) return { ok: false, message: "Couldn't add the partner. Please try again." }
  await logActivity({ org, actor: who, action: "partner.created", entity: "partner", entityId: data.id, partnerId: data.id, summary: `Added ${name} as a partner` })
  refresh(data.id)
  redirect(`/partners/${data.id}`)
}

export async function updatePartner(partnerId: string, _prev: PartnerFormState, formData: FormData): Promise<PartnerFormState> {
  const { org, who } = await ctxW()
  if (!(await ownsPartner(org, partnerId))) return { ok: false, message: "Unknown partner." }
  const { name, mailOk, row } = readPartner(formData)
  if (!name) return { ok: false, message: "The partner needs a name." }
  if (!mailOk) return { ok: false, message: "That email address doesn't look right." }
  const { error } = await createAdminClient().from("partners").update(row).eq("id", partnerId).eq("organisation_id", org)
  if (error) return { ok: false, message: "Couldn't save the changes. Please try again." }
  await logActivity({ org, actor: who, action: "partner.updated", entity: "partner", entityId: partnerId, partnerId, summary: `Updated ${name}'s details` })
  refresh(partnerId)
  return { ok: true, message: "Saved." }
}
