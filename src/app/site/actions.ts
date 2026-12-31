"use server"

import { after } from "next/server"

import { createAdminClient } from "@/lib/supabase/admin"
import { emailConfigured, sendEmail } from "@/lib/notifications"

export type DemoState = { ok: boolean; message: string } | null

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

const clean = (v: FormDataEntryValue | null, max: number) => String(v ?? "").trim().slice(0, max)

const escape = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!)

export async function requestDemo(_prev: DemoState, fd: FormData): Promise<DemoState> {
  // Hidden field people never see. Bots fill it in.
  if (clean(fd.get("website"), 200)) return { ok: true, message: "Request sent. We'll reply within two working days." }

  const name = clean(fd.get("name"), 120)
  const email = clean(fd.get("email"), 200).toLowerCase()
  const club = clean(fd.get("club"), 160)
  const role = clean(fd.get("role"), 120) || null
  const country = clean(fd.get("country"), 80) || null
  const message = clean(fd.get("message"), 2000) || null

  if (!name || !club) return { ok: false, message: "Add your name and your club so we know who to reply to." }
  if (!EMAIL.test(email)) return { ok: false, message: "That email address doesn't look complete. Check it and send again." }

  const db = createAdminClient()

  // One request per address per hour is plenty.
  const since = new Date(Date.now() - 60 * 60 * 1000).toISOString()
  const { count } = await db.from("demo_requests").select("id", { count: "exact", head: true }).eq("email", email).gte("created_at", since)
  if ((count ?? 0) > 0) return { ok: true, message: "We already have your request. We'll reply within two working days." }

  const { error } = await db.from("demo_requests").insert({ name, email, club, role, country, message })
  if (error) return { ok: false, message: "The request didn't go through. Try again in a minute." }

  const to = (process.env.DEMO_REQUEST_TO ?? "").split(",").map((s) => s.trim()).filter(Boolean)
  if (to.length && emailConfigured()) {
    after(async () => {
      const lines: [string, string | null][] = [["Name", name], ["Email", email], ["Club", club], ["Role", role], ["Country", country], ["Message", message]]
      const rows = lines.filter(([, v]) => v).map(([k, v]) => `<p style="margin:0 0 8px"><strong>${k}:</strong> ${escape(v!)}</p>`).join("")
      const text = lines.filter(([, v]) => v).map(([k, v]) => `${k}: ${v}`).join("\n")
      try {
        await sendEmail(to, `Demo request: ${club}`, `<div style="font-family:system-ui,sans-serif;font-size:14px">${rows}</div>`, text)
      } catch {
        // The request is saved either way.
      }
    })
  }

  return { ok: true, message: "Request sent. We'll reply within two working days." }
}
