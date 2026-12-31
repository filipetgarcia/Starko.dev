"use server"

import { revalidatePath } from "next/cache"

import type { FormState } from "@/components/action-form"
import { logActivity } from "@/lib/activity"
import { str } from "@/lib/form-values"
import { parseMoney } from "@/lib/money"
import { createAdminClient } from "@/lib/supabase/admin"
import { ALLOCATION_RATE_KEYS, PLACEMENT_RATE_KEYS } from "@/lib/valuation"
import { getActionWorkspace } from "@/lib/workspace"

export async function saveRates(_prev: FormState, fd: FormData): Promise<FormState> {
  const w = await getActionWorkspace()
  const org = w.organisation!.id
  const keep: { organisation_id: string; key: string; unit_value: number }[] = []
  const clear: string[] = []
  for (const [key, label] of [...PLACEMENT_RATE_KEYS, ...ALLOCATION_RATE_KEYS]) {
    const v = parseMoney(str(fd, key, 30))
    if (v === null) clear.push(key)
    else if (!Number.isFinite(v)) return { ok: false, message: `"${label}" should be a number.` }
    else keep.push({ organisation_id: org, key, unit_value: v })
  }
  const supabase = createAdminClient()
  if (keep.length) {
    const { error } = await supabase.from("value_rates").upsert(keep, { onConflict: "organisation_id,key" })
    if (error) return { ok: false, message: "Couldn't save the rate card. Try again." }
  }
  if (clear.length) await supabase.from("value_rates").delete().eq("organisation_id", org).in("key", clear)
  await logActivity({ org, actor: w.displayName, action: "rates.updated", entity: "rates", summary: `Updated the rate card (${keep.length} rates set)` })
  for (const p of ["/inventory", "/reports", "/pipeline"]) revalidatePath(p)
  return { ok: true, message: "Rate card saved." }
}
