import { ASSET_COLUMNS, getAllocationRequests, getAllocations, withUrls, type AssetRecord } from "@/lib/partners"
import { getPartnerGuestRequests } from "@/lib/hospitality"
import { createAdminClient } from "@/lib/supabase/admin"
import { withProofUrls } from "@/lib/storage"
import { getUploadItems, type UploadLinkContext } from "@/lib/upload-links"

export type PartnerStep = {
  id: string
  title: string
  due_date: string
  done_at: string | null
  activation: { id: string; title: string; activation_date: string } | null
}

// Everything a partner sees in their hub. Only ever reads this partner's own rows.
export async function getHubData(ctx: UploadLinkContext) {
  const supabase = createAdminClient()
  const org = ctx.organisation.id
  const partnerId = ctx.partner.id

  const [partnerRes, assetsRes, fixturesRes, proofRes, stepsRes, items, allocations, requests, guestRequests, orgRes] = await Promise.all([
    supabase.from("partners").select("name, tier, contact_name, contract_end").eq("id", partnerId).single(),
    supabase
      .from("assets")
      .select(ASSET_COLUMNS)
      .eq("organisation_id", org)
      .eq("partner_id", partnerId)
      .order("created_at", { ascending: false }),
    supabase
      .from("fixtures")
      .select("id, opponent, kickoff, competition")
      .eq("organisation_id", org)
      .eq("is_home", true)
      .gte("kickoff", new Date().toISOString())
      .order("kickoff")
      .limit(6),
    supabase
      .from("proof")
      .select("id, title, note, file_path, file_name, external_url, partner_status, partner_comment, created_at, obligations!inner(partner_id, fixtures(opponent))")
      .eq("organisation_id", org)
      .eq("obligations.partner_id", partnerId)
      .eq("shared_with_partner", true)
      .order("created_at", { ascending: false })
      .limit(30),
    supabase
      .from("activation_steps")
      .select("id, title, due_date, done_at, activations!inner(id, title, activation_date, partner_id, status)")
      .eq("organisation_id", org)
      .eq("owner", "partner")
      .eq("activations.partner_id", partnerId)
      .neq("activations.status", "cancelled")
      .order("due_date"),
    getUploadItems(ctx),
    getAllocations(org, partnerId),
    getAllocationRequests(org, partnerId),
    getPartnerGuestRequests(org, partnerId),
    supabase.from("organisations").select("guest_cutoff_hours").eq("id", org).single(),
  ])
  const error = partnerRes.error ?? assetsRes.error ?? fixturesRes.error ?? proofRes.error ?? stepsRes.error
  if (error) throw new Error(error.message)

  const assets = await withUrls(((assetsRes.data ?? []) as unknown as AssetRecord[]).filter((a) => a.lifecycle !== "archived"))
  const archivedCount = (assetsRes.data ?? []).filter((a) => (a as { lifecycle: string }).lifecycle === "archived").length

  if (!partnerRes.data) throw new Error("Partner not found")

  return {
    partner: partnerRes.data,
    assets,
    archivedCount,
    fixtures: fixturesRes.data ?? [],
    proof: (await withProofUrls((proofRes.data ?? []) as unknown as { file_path: string | null; external_url: string | null }[])).map((p) => {
      const row = p as unknown as {
        id: string
        title: string | null
        note: string | null
        file_path: string | null
        url: string | null
        partner_status: "pending" | "approved" | "queried"
        partner_comment: string | null
        created_at: string
        obligations: { fixtures: { opponent: string } | null } | null
      }
      return { ...row, opponent: row.obligations?.fixtures?.opponent ?? null }
    }),
    steps: (stepsRes.data ?? []).map((s) => {
      const row = s as unknown as PartnerStep & { activations: PartnerStep["activation"] }
      return { ...row, activation: row.activations }
    }),
    items,
    allocations,
    requests,
    guestRequests,
    guestCutoffHours: orgRes.data?.guest_cutoff_hours ?? 48,
  }
}
