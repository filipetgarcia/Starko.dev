"use server"

import { revalidatePath } from "next/cache"

import type { FormState } from "@/components/action-form"
import { emailConfigured, sendStaffDigest } from "@/lib/notifications"
import { createAdminClient } from "@/lib/supabase/admin"
import { getActionWorkspace } from "@/lib/workspace"

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

export async function saveNotificationSettings(_prev: FormState, formData: FormData): Promise<FormState> {
  const w = await getActionWorkspace("admin")
  const recipients = String(formData.get("staff_recipients") ?? "")
    .split(/[\s,;]+/)
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean)
  const bad = recipients.find((e) => !EMAIL.test(e))
  if (bad) return { ok: false, message: `"${bad}" isn't an email address.` }
  if (recipients.length > 20) return { ok: false, message: "Up to 20 people can get the daily summary." }
  const staffDigest = formData.get("staff_digest") === "on"
  if (staffDigest && !recipients.length) return { ok: false, message: "Add at least one email for the daily summary." }
  const lead = Math.min(30, Math.max(1, Number(formData.get("reminder_lead_days")) || 7))
  const gap = Math.min(14, Math.max(1, Number(formData.get("reminder_gap_days")) || 3))

  const { error } = await createAdminClient().from("notification_settings").upsert({
    organisation_id: w.organisation!.id,
    staff_digest: staffDigest,
    staff_recipients: [...new Set(recipients)],
    partner_reminders: formData.get("partner_reminders") === "on",
    reminder_lead_days: lead,
    reminder_gap_days: gap,
    updated_at: new Date().toISOString(),
    updated_by: w.displayName,
  })
  if (error) return { ok: false, message: "Couldn't save. Try again." }
  revalidatePath("/notifications")
  return { ok: true, message: "Saved." }
}

// Sends today's summary to the person clicking, so they can see what it looks like.
export async function sendTestDigest(): Promise<FormState> {
  const w = await getActionWorkspace("admin")
  if (!emailConfigured()) return { ok: false, message: "Email sending isn't set up yet, so nothing was sent." }
  if (!EMAIL.test(w.email) || w.email.endsWith(".example")) {
    return { ok: false, message: "Your account doesn't have a real email address to send to." }
  }
  const result = await sendStaffDigest(w.organisation!.id, [w.email], "test")
  revalidatePath("/notifications")
  return result.ok ? { ok: true, message: `Sent to ${w.email}.` } : { ok: false, message: result.error }
}
