import { NextResponse, type NextRequest } from "next/server"

import { runDaily } from "@/lib/notifications"
import { createAdminClient } from "@/lib/supabase/admin"

// Called once a day by Vercel Cron (see vercel.json). Vercel sends the CRON_SECRET as a bearer token.
export async function GET(request: NextRequest) {
  const secret = process.env.CRON_SECRET
  if (!secret || request.headers.get("authorization") !== `Bearer ${secret}`) {
    return NextResponse.json({ error: "Not allowed" }, { status: 401 })
  }

  const { data: orgs } = await createAdminClient()
    .from("notification_settings")
    .select("organisation_id")
    .or("staff_digest.eq.true,partner_reminders.eq.true")

  const results: Record<string, unknown> = {}
  for (const o of orgs ?? []) {
    try {
      results[o.organisation_id] = await runDaily(o.organisation_id)
    } catch (e) {
      results[o.organisation_id] = { error: e instanceof Error ? e.message : "failed" }
    }
  }
  return NextResponse.json({ ran: Object.keys(results).length, results })
}
