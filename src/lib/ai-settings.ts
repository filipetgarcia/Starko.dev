// Whether a club lets Starko send its data to the AI service (Anthropic) and run the daily news check.
// Both are on by default and can be switched off in Settings.

import { createAdminClient } from "@/lib/supabase/admin"

export async function clubSwitches(org: string) {
  const { data } = await createAdminClient().from("organisations").select("ai_enabled, news_enabled").eq("id", org).maybeSingle()
  return { ai: data?.ai_enabled !== false, news: data?.news_enabled !== false }
}

// The AI key, or null when there's no key or the club has switched AI off.
export async function aiKeyFor(org: string) {
  const key = process.env.ANTHROPIC_API_KEY
  if (!key) return null
  return (await clubSwitches(org)).ai ? key : null
}
