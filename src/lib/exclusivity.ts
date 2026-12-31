// Category exclusivity: a partner whose active contract makes them the only partner the club
// can sign in their business category (e.g. the only bank). Checked before selling to someone else.

import { todayIso } from "@/lib/format"
import { createAdminClient } from "@/lib/supabase/admin"

export type Clash = { partnerId: string; partner: string; category: string; contractId: string; contractTitle: string; endsOn: string }

export const normCategory = (c: string | null | undefined) => (c ?? "").trim().toLowerCase().replace(/\s+/g, " ")

export async function findClashes(org: string, category: string | null | undefined, exceptPartnerId?: string | null): Promise<Clash[]> {
  const want = normCategory(category)
  if (!want) return []
  const { data } = await createAdminClient()
    .from("contracts")
    .select("id, title, ends_on, partner_id, partners!inner(name, category)")
    .eq("organisation_id", org)
    .eq("status", "active")
    .eq("category_exclusive", true)
    .gte("ends_on", todayIso())
  return (data ?? [])
    .filter((c) => c.partner_id !== exceptPartnerId)
    .map((c) => {
      const p = c.partners as unknown as { name: string; category: string | null }
      return { partnerId: c.partner_id, partner: p.name, category: p.category ?? "", contractId: c.id, contractTitle: c.title, endsOn: c.ends_on }
    })
    .filter((c) => normCategory(c.category) === want)
}

// The category of whoever a deal is with: the partner's, or the prospect's sector.
export function dealCategory(deal: { partners?: unknown; prospects?: unknown } | null) {
  const partner = deal?.partners as { category?: string | null } | null | undefined
  const prospect = deal?.prospects as { sector?: string | null } | null | undefined
  return partner?.category || prospect?.sector || null
}
