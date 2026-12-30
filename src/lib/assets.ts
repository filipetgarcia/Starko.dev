import { checkSpec } from "@/lib/specs"
import { createAdminClient } from "@/lib/supabase/admin"
import { checkLink, PROVIDER_LABELS } from "@/lib/links"
import { statObject } from "@/lib/storage"

type RecordInput = {
  organisationId: string
  partnerId: string
  path: string
  fileName: string
  uploadedBy: "partner" | "club"
  title?: string | null
  kind?: string | null
  channel?: string | null
  obligationId?: string | null
  uploadLinkId?: string | null
  replacesAssetId?: string | null
  width?: number | null
  height?: number | null
  note?: string | null
}

const KINDS = new Set(["artwork", "logo", "video", "social", "guidelines", "copy", "other"])

function guessKind(mime: string) {
  if (mime.startsWith("video/")) return "video"
  if (mime === "application/pdf") return "artwork"
  return "artwork"
}

// Saves an uploaded file into the asset library. If it replaces an earlier asset,
// the earlier one is archived (never deleted) and the version number goes up.
export async function recordAsset(input: RecordInput) {
  const supabase = createAdminClient()
  const stored = await statObject(input.path)
  if (!stored) return { ok: false as const, error: "The file didn't arrive. Please try uploading again." }

  let replaced: { id: string; title: string | null; kind: string; channel: string | null; version: number } | null = null
  if (input.replacesAssetId) {
    const { data } = await supabase
      .from("assets")
      .select("id, title, kind, channel, version")
      .eq("id", input.replacesAssetId)
      .eq("organisation_id", input.organisationId)
      .eq("partner_id", input.partnerId)
      .maybeSingle()
    replaced = data
  }

  const width = input.width ? Math.round(input.width) : null
  const height = input.height ? Math.round(input.height) : null
  const channel = input.channel ?? replaced?.channel ?? null
  const spec = checkSpec(channel, { mimeType: stored.mimeType, sizeBytes: stored.sizeBytes, width, height })

  let version = (replaced?.version ?? 0) + 1
  if (input.obligationId && !replaced) {
    const { count } = await supabase
      .from("assets")
      .select("id", { count: "exact", head: true })
      .eq("obligation_id", input.obligationId)
    version = (count ?? 0) + 1
  }

  const kind = input.kind && KINDS.has(input.kind) ? input.kind : (replaced?.kind ?? guessKind(stored.mimeType))
  const title = input.title?.trim() || replaced?.title || input.fileName.replace(/\.[^.]+$/, "")

  const { data: asset, error } = await supabase
    .from("assets")
    .insert({
      organisation_id: input.organisationId,
      partner_id: input.partnerId,
      obligation_id: input.obligationId ?? null,
      upload_link_id: input.uploadLinkId ?? null,
      replaces_asset_id: replaced?.id ?? null,
      file_path: input.path,
      file_name: input.fileName.slice(0, 200),
      title: title.slice(0, 200),
      kind,
      channel,
      version,
      lifecycle: "live",
      uploaded_by: input.uploadedBy,
      valid_from: new Date().toISOString().slice(0, 10),
      mime_type: stored.mimeType,
      size_bytes: stored.sizeBytes,
      width,
      height,
      partner_note: input.note?.trim().slice(0, 1000) || null,
      spec_status: channel ? spec.status : "pending",
      spec_notes: channel ? spec.notes.join(" ") || null : null,
    })
    .select("id")
    .single()
  if (error || !asset) return { ok: false as const, error: "Couldn't save the file. Please try again." }

  if (replaced) {
    await supabase
      .from("assets")
      .update({ lifecycle: "archived", archived_at: new Date().toISOString(), valid_to: new Date().toISOString().slice(0, 10) })
      .eq("id", replaced.id)
  }

  return { ok: true as const, assetId: asset.id, spec, replaced: Boolean(replaced) }
}

export async function setLifecycle(organisationId: string, assetId: string, lifecycle: "live" | "archived") {
  const supabase = createAdminClient()
  const now = new Date().toISOString()
  await supabase
    .from("assets")
    .update(
      lifecycle === "archived"
        ? { lifecycle, archived_at: now, valid_to: now.slice(0, 10) }
        : { lifecycle, archived_at: null, valid_to: null, valid_from: now.slice(0, 10) }
    )
    .eq("id", assetId)
    .eq("organisation_id", organisationId)
}

type LinkInput = {
  organisationId: string
  partnerId: string
  url: string
  uploadedBy: "partner" | "club"
  title?: string | null
  kind?: string | null
  replacesAssetId?: string | null
  uploadLinkId?: string | null
  note?: string | null
}

// Adds a file that lives elsewhere (SharePoint, OneDrive, Drive...) to the library as a link.
// Starko can't open the file, so it can't check it against the spec: it's marked for a manual check.
export async function recordLinkAsset(input: LinkInput) {
  const link = checkLink(input.url)
  if (!link.ok) return { ok: false as const, error: link.error }

  const supabase = createAdminClient()
  let replaced: { id: string; title: string | null; kind: string; channel: string | null; version: number } | null = null
  if (input.replacesAssetId) {
    const { data } = await supabase
      .from("assets")
      .select("id, title, kind, channel, version")
      .eq("id", input.replacesAssetId)
      .eq("organisation_id", input.organisationId)
      .eq("partner_id", input.partnerId)
      .maybeSingle()
    replaced = data
  }

  const title = input.title?.trim() || replaced?.title
  if (!title) return { ok: false as const, error: "Give the file a name." }
  const kind = input.kind && KINDS.has(input.kind) ? input.kind : (replaced?.kind ?? "artwork")
  const today = new Date().toISOString().slice(0, 10)

  const { data: asset, error } = await supabase
    .from("assets")
    .insert({
      organisation_id: input.organisationId,
      partner_id: input.partnerId,
      upload_link_id: input.uploadLinkId ?? null,
      replaces_asset_id: replaced?.id ?? null,
      source: "link",
      external_url: link.url,
      external_provider: link.provider,
      file_path: null,
      file_name: `${PROVIDER_LABELS[link.provider]} link`,
      title: title.slice(0, 200),
      kind,
      channel: replaced?.channel ?? null,
      version: (replaced?.version ?? 0) + 1,
      lifecycle: "live",
      uploaded_by: input.uploadedBy,
      valid_from: today,
      partner_note: input.note?.trim().slice(0, 1000) || null,
      spec_status: "pending",
      spec_notes: "Linked file: check it against the spec by hand.",
    })
    .select("id")
    .single()
  if (error || !asset) return { ok: false as const, error: "Couldn't save the link. Please try again." }

  if (replaced) {
    await supabase
      .from("assets")
      .update({ lifecycle: "archived", archived_at: new Date().toISOString(), valid_to: today })
      .eq("id", replaced.id)
  }
  return { ok: true as const, assetId: asset.id, replaced: Boolean(replaced), warning: link.warning, provider: link.provider }
}
