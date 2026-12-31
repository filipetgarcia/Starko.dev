"use server"

import { revalidatePath } from "next/cache"

import type { FormState } from "@/components/action-form"
import { logActivity } from "@/lib/activity"
import { str } from "@/lib/form-values"
import { CURRENCIES } from "@/lib/money"
import { isTimezone } from "@/lib/tz"
import { createAdminClient } from "@/lib/supabase/admin"
import { getActionWorkspace } from "@/lib/workspace"

export async function saveClubSettings(_prev: FormState, fd: FormData): Promise<FormState> {
  const w = await getActionWorkspace("admin")
  const name = str(fd, "name", 120)
  if (!name) return { ok: false, message: "The club needs a name." }
  const currency = str(fd, "currency", 3)
  if (!(CURRENCIES as readonly string[]).includes(currency)) return { ok: false, message: "Choose a currency." }
  const cutoff = Math.round(Number(str(fd, "guest_cutoff_hours", 4)))
  if (!Number.isFinite(cutoff) || cutoff < 0 || cutoff > 336) return { ok: false, message: "The guest cutoff should be between 0 and 336 hours." }
  const timezone = str(fd, "timezone", 60)
  if (!isTimezone(timezone)) return { ok: false, message: "Choose a time zone." }
  const { error } = await createAdminClient()
    .from("organisations")
    .update({ name, currency, guest_cutoff_hours: cutoff, timezone })
    .eq("id", w.organisation!.id)
  if (error) return { ok: false, message: "Couldn't save. Try again." }
  await logActivity({ org: w.organisation!.id, actor: w.displayName, action: "settings.updated", entity: "settings", summary: `Updated club settings (currency ${currency}, time zone ${timezone}, guest names close ${cutoff}h before)` })
  revalidatePath("/", "layout")
  return { ok: true, message: "Saved. It can take a few minutes to show everywhere." }
}
