import { NextResponse, type NextRequest } from "next/server"

import { runDaily } from "@/lib/notifications"
import { createAdminClient } from "@/lib/supabase/admin"

// News checks can take a while.
export const maxDuration = 60

// Called once a day by Vercel Cron (see vercel.json). Vercel sends the CRON_SECRET as a bearer token.
export async function GET(request: NextRequest) {
  const secret = process.env.CRON_SECRET
  if (!secret || request.headers.get("authorization") !== `Bearer ${secret}`) {
    return NextResponse.json({ error: "Not allowed" }, { status: 401 })
  }

  // Every club: news and renewals run for all of them; emails only go where they're switched on.
  const { data: rows } = await createAdminClient().from("organisations").select("id")
  const orgs = (rows ?? []).map((r) => ({ organisation_id: r.id }))

  const results: Record<string, unknown> = {}
  for (const o of orgs) {
    try {
      results[o.organisation_id] = await runDaily(o.organisation_id)
    } catch (e) {
      results[o.organisation_id] = { error: e instanceof Error ? e.message : "failed" }
    }
  }
  return NextResponse.json({ ran: Object.keys(results).length, results })
}
