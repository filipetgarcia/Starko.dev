"use server"

import { revalidatePath } from "next/cache"

import type { FormState } from "@/components/action-form"
import { str } from "@/lib/form-values"
import { logActivity } from "@/lib/activity"
import { parseGuestLines } from "@/lib/hospitality"
import { createAdminClient } from "@/lib/supabase/admin"
import { getActionWorkspace } from "@/lib/workspace"

const refresh = () => {
  revalidatePath("/hospitality")
  revalidatePath("/partners", "layout")
}

export async function addGuests(requestId: string, _prev: FormState, fd: FormData): Promise<FormState> {
  const w = await getActionWorkspace()
  const org = w.organisation!.id
  const supabase = createAdminClient()
  const { data: req } = await supabase
    .from("allocation_requests")
    .select("id, partner_id, fixture_id, quantity, allocations(guests_per_unit), guests(id)")
    .eq("id", requestId)
    .eq("organisation_id", org)
    .maybeSingle()
  if (!req || !req.fixture_id) return { ok: false, message: "That request isn't for a match." }
  const lines = parseGuestLines(str(fd, "names", 5000))
  if (!lines.length) return { ok: false, message: "Type at least one name." }
  const places = req.quantity * ((req.allocations as unknown as { guests_per_unit: number } | null)?.guests_per_unit ?? 1)
  const free = places - (req.guests as unknown[]).length
  // The club can go over the allocation (e.g. a late extra); it's flagged on the list rather than blocked.
  const { error } = await supabase.from("guests").insert(
    lines.map((g) => ({
      organisation_id: org,
      request_id: req.id,
      partner_id: req.partner_id,
      fixture_id: req.fixture_id,
      name: g.name,
      email: g.email,
      dietary: g.dietary,
      added_by: "club",
    }))
  )
  if (error) return { ok: false, message: "Couldn't add the names. Try again." }
  await logActivity({ org, actor: w.displayName, action: "guest.added", entity: "guest", entityId: req.id, partnerId: req.partner_id, summary: `Added ${lines.length} ${lines.length === 1 ? "guest" : "guests"}: ${lines.map((l) => l.name).join(", ")}` })
  refresh()
  const over = lines.length - Math.max(0, free)
  return { ok: true, message: `Added ${lines.length}.${over > 0 ? ` That's ${over} over their allocation.` : ""}` }
}

export async function toggleCheckIn(guestId: string, checkedIn: boolean) {
  const w = await getActionWorkspace()
  await createAdminClient()
    .from("guests")
    .update({ checked_in_at: checkedIn ? new Date().toISOString() : null })
    .eq("id", guestId)
    .eq("organisation_id", w.organisation!.id)
  refresh()
}

export async function removeGuest(guestId: string) {
  const w = await getActionWorkspace()
  const { data } = await createAdminClient().from("guests").delete().eq("id", guestId).eq("organisation_id", w.organisation!.id).select("name, partner_id").maybeSingle()
  if (data) await logActivity({ org: w.organisation!.id, actor: w.displayName, action: "guest.removed", entity: "guest", partnerId: data.partner_id, summary: `Removed guest ${data.name}` })
  refresh()
}
