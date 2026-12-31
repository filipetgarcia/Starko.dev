import { createAdminClient } from "@/lib/supabase/admin"
import { signedReadUrls, withProofUrls } from "@/lib/storage"

export type Lifecycle = "live" | "scheduled" | "archived"

export type AssetRecord = {
  id: string
  partner_id: string | null
  title: string | null
  file_name: string
  file_path: string | null
  kind: string
  channel: string | null
  version: number
  lifecycle: Lifecycle
  archived_at: string | null
  valid_from: string | null
  valid_to: string | null
  spec_status: "pending" | "passed" | "failed"
  spec_notes: string | null
  mime_type: string | null
  size_bytes: number | null
  width: number | null
  height: number | null
  uploaded_by: "partner" | "club"
  partner_note: string | null
  created_at: string
  source: "upload" | "link"
  external_url: string | null
  external_provider: string | null
  url?: string
}

export type AllocationRecord = {
  id: string
  partner_id: string
  kind: string
  label: string
  season: string
  total: number
  used: number
  pending: number
  remaining: number
}

export type AllocationRequestRecord = {
  id: string
  allocation_id: string
  partner_id: string
  quantity: number
  status: "requested" | "confirmed" | "declined"
  note: string | null
  requested_by: string
  channel: string | null
  raised_by: string | null
  decided_by: string | null
  created_at: string
  fixture: { opponent: string; kickoff: string } | null
  allocation: { label: string } | null
  partner?: { name: string } | null
}

export const ASSET_COLUMNS =
  "id, partner_id, title, file_name, file_path, kind, channel, version, lifecycle, archived_at, valid_from, valid_to, spec_status, spec_notes, mime_type, size_bytes, width, height, uploaded_by, partner_note, created_at, source, external_url, external_provider"

export const KIND_LABELS: Record<string, string> = {
  artwork: "Artwork",
  logo: "Logos",
  video: "Video",
  social: "Social",
  guidelines: "Brand guidelines",
  copy: "Copy",
  other: "Other",
}

export const CHANNEL_LABELS: Record<string, string> = {
  led: "LED boards",
  in_bowl: "In-bowl screen",
  concourse: "Concourse screens",
  boards: "Perimeter / dasher boards",
  surface: "Ice or pitch logos",
  kit: "Kit and shirt",
  naming: "Naming rights",
  broadcast: "Broadcast and streaming",
  social: "Social",
  hospitality: "Hospitality",
  print: "Print",
  web: "Website",
  other: "Other",
}

export async function withUrls(assets: AssetRecord[]) {
  const urls = await signedReadUrls(assets.map((a) => a.file_path))
  return assets.map((a) => ({
    ...a,
    url: a.source === "link" ? (a.external_url ?? undefined) : ((a.file_path ? urls.get(a.file_path) : undefined) ?? undefined),
  }))
}

export async function getAllocations(organisationId: string, partnerId?: string) {
  const supabase = createAdminClient()
  let q = supabase
    .from("allocations")
    .select("id, partner_id, kind, label, season, total, allocation_requests(quantity, status)")
    .eq("organisation_id", organisationId)
    .order("created_at")
  if (partnerId) q = q.eq("partner_id", partnerId)
  const { data, error } = await q
  if (error) throw new Error(error.message)

  return (data ?? []).map((a) => {
    const reqs = (a.allocation_requests ?? []) as { quantity: number; status: string }[]
    const used = reqs.filter((r) => r.status === "confirmed").reduce((n, r) => n + r.quantity, 0)
    const pending = reqs.filter((r) => r.status === "requested").reduce((n, r) => n + r.quantity, 0)
    return {
      id: a.id,
      partner_id: a.partner_id,
      kind: a.kind,
      label: a.label,
      season: a.season,
      total: a.total,
      used,
      pending,
      remaining: Math.max(0, a.total - used - pending),
    } satisfies AllocationRecord
  })
}

export async function getAllocationRequests(organisationId: string, partnerId?: string) {
  let q = createAdminClient()
    .from("allocation_requests")
    .select(
      "id, allocation_id, partner_id, quantity, status, note, requested_by, channel, raised_by, decided_by, created_at, fixtures(opponent, kickoff), allocations(label), partners(name)"
    )
    .eq("organisation_id", organisationId)
    .order("created_at", { ascending: false })
  if (partnerId) q = q.eq("partner_id", partnerId)
  const { data, error } = await q
  if (error) throw new Error(error.message)
  return (data ?? []).map((r) => {
    const row = r as unknown as AllocationRequestRecord & {
      fixtures: AllocationRequestRecord["fixture"]
      allocations: AllocationRequestRecord["allocation"]
      partners: { name: string } | null
    }
    return { ...row, fixture: row.fixtures, allocation: row.allocations, partner: row.partners }
  })
}

export async function getPartnerList(organisationId: string) {
  const supabase = createAdminClient()
  const [partnersRes, assetsRes, obligationsRes, activationsRes, linksRes, allocations] = await Promise.all([
    supabase
      .from("partners")
      .select("id, name, tier, category, language, contact_name, contact_email, contract_end")
      .eq("organisation_id", organisationId)
      .order("name"),
    supabase.from("assets").select("partner_id, lifecycle").eq("organisation_id", organisationId),
    supabase.from("obligations").select("partner_id, status").eq("organisation_id", organisationId).neq("status", "delivered"),
    supabase
      .from("activations")
      .select("partner_id, title, activation_date, status")
      .eq("organisation_id", organisationId)
      .in("status", ["planned", "in_progress"])
      .order("activation_date"),
    supabase
      .from("upload_links")
      .select("partner_id, token, expires_at")
      .eq("organisation_id", organisationId)
      .neq("status", "revoked")
      .gt("expires_at", new Date().toISOString()),
    getAllocations(organisationId),
  ])
  const error = partnersRes.error ?? assetsRes.error ?? obligationsRes.error ?? activationsRes.error ?? linksRes.error
  if (error) throw new Error(error.message)

  return (partnersRes.data ?? []).map((p) => {
    const assets = (assetsRes.data ?? []).filter((a) => a.partner_id === p.id)
    const tickets = allocations.filter((a) => a.partner_id === p.id && a.kind === "tickets")
    return {
      ...p,
      liveAssets: assets.filter((a) => a.lifecycle === "live").length,
      archivedAssets: assets.filter((a) => a.lifecycle === "archived").length,
      openObligations: (obligationsRes.data ?? []).filter((o) => o.partner_id === p.id).length,
      nextActivation: (activationsRes.data ?? []).find((a) => a.partner_id === p.id) ?? null,
      hubToken: (linksRes.data ?? []).find((l) => l.partner_id === p.id)?.token ?? null,
      tickets: tickets.length
        ? { total: tickets.reduce((n, a) => n + a.total, 0), remaining: tickets.reduce((n, a) => n + a.remaining, 0) }
        : null,
    }
  })
}

export async function getPartnerDetail(organisationId: string, partnerId: string) {
  const supabase = createAdminClient()
  const { data: partner, error } = await supabase
    .from("partners")
    .select("id, name, tier, category, language, contact_name, contact_email, contract_end")
    .eq("organisation_id", organisationId)
    .eq("id", partnerId)
    .maybeSingle()
  if (error) throw new Error(error.message)
  if (!partner) return null

  const [assetsRes, obligationsRes, proofRes, activationsRes, linkRes, allocations, requests] = await Promise.all([
    supabase
      .from("assets")
      .select(ASSET_COLUMNS)
      .eq("organisation_id", organisationId)
      .eq("partner_id", partnerId)
      .order("created_at", { ascending: false }),
    supabase
      .from("obligations")
      .select("id, title, placement, due_date, status, asset_id, fixtures(opponent)")
      .eq("organisation_id", organisationId)
      .eq("partner_id", partnerId)
      .neq("status", "delivered")
      .order("due_date"),
    supabase
      .from("proof")
      .select("id, title, note, file_path, file_name, external_url, partner_status, partner_comment, created_at, obligations!inner(partner_id)")
      .eq("organisation_id", organisationId)
      .eq("obligations.partner_id", partnerId)
      .order("created_at", { ascending: false })
      .limit(50),
    supabase
      .from("activations")
      .select("id, title, activation_date, status, activation_steps(id, done_at)")
      .eq("organisation_id", organisationId)
      .eq("partner_id", partnerId)
      .order("activation_date"),
    supabase
      .from("upload_links")
      .select("token, expires_at")
      .eq("organisation_id", organisationId)
      .eq("partner_id", partnerId)
      .neq("status", "revoked")
      .gt("expires_at", new Date().toISOString())
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle(),
    getAllocations(organisationId, partnerId),
    getAllocationRequests(organisationId, partnerId),
  ])
  const err = assetsRes.error ?? obligationsRes.error ?? proofRes.error ?? activationsRes.error ?? linkRes.error
  if (err) throw new Error(err.message)

  const assets = await withUrls((assetsRes.data ?? []) as unknown as AssetRecord[])

  return {
    partner,
    assets,
    obligations: (obligationsRes.data ?? []) as unknown as {
      id: string
      title: string
      placement: string | null
      due_date: string
      status: string
      asset_id: string | null
      fixtures: { opponent: string } | null
    }[],
    proof: await withProofUrls(
      (proofRes.data ?? []) as unknown as {
        id: string
        title: string | null
        note: string | null
        file_path: string | null
        file_name: string | null
        external_url: string | null
        partner_status: "pending" | "approved" | "queried"
        partner_comment: string | null
        created_at: string
      }[]
    ),
    activations: (activationsRes.data ?? []).map((a) => {
      const steps = (a.activation_steps ?? []) as { id: string; done_at: string | null }[]
      return { ...a, done: steps.filter((s) => s.done_at).length, steps: steps.length }
    }),
    hubToken: linkRes.data?.token ?? null,
    allocations,
    requests,
  }
}
