"use server"

import { revalidatePath } from "next/cache"
import { redirect } from "next/navigation"

import type { FormState } from "@/components/action-form"
import { addDays, todayIso } from "@/lib/format"
import { email as readEmail, optStr, str } from "@/lib/form-values"
import { SIGNAL_LABELS, refreshIntel, type Signal } from "@/lib/intel"
import { createAdminClient } from "@/lib/supabase/admin"
import { getActionWorkspace } from "@/lib/workspace"

async function ctx() {
  const w = await getActionWorkspace()
  return { org: w.organisation!.id, who: w.displayName }
}

const refresh = () => {
  revalidatePath("/intelligence")
  revalidatePath("/pipeline")
}

export async function checkNews(): Promise<FormState> {
  const { org } = await ctx()
  const r = await refreshIntel(org, { limit: 15 })
  refresh()
  if (!r.checked) return { ok: false, message: "Nothing on the watch list. Add a prospect, or turn on news for a partner." }
  const base = `Checked ${r.checked} ${r.checked === 1 ? "company" : "companies"}: ${r.found ? `${r.found} new ${r.found === 1 ? "item" : "items"}` : "nothing new"}.`
  return r.errors.length ? { ok: false, message: `${base} Couldn't reach the news for ${r.errors.length}. Try again later.` } : { ok: true, message: base }
}

export async function setStatus(itemId: string, status: "new" | "actioned" | "dismissed") {
  const { org } = await ctx()
  await createAdminClient().from("intel_items").update({ status }).eq("id", itemId).eq("organisation_id", org)
  refresh()
}

// Turn a signal into a deal, or a step on the open deal if there is one.
export async function dealFromSignal(itemId: string) {
  const { org, who } = await ctx()
  const supabase = createAdminClient()
  const { data: item } = await supabase
    .from("intel_items")
    .select("id, title, signal, suggested_action, partner_id, prospect_id, partners(name), prospects(name)")
    .eq("id", itemId)
    .eq("organisation_id", org)
    .maybeSingle()
  if (!item) return
  const name =
    (item.partners as unknown as { name: string } | null)?.name ?? (item.prospects as unknown as { name: string } | null)?.name ?? "Company"
  const today = todayIso()

  const { data: existing } = await supabase
    .from("deals")
    .select("id")
    .eq("organisation_id", org)
    .eq(item.partner_id ? "partner_id" : "prospect_id", (item.partner_id ?? item.prospect_id)!)
    .in("stage", ["lead", "contacted", "meeting", "proposal", "negotiation"])
    .order("updated_at", { ascending: false })
    .limit(1)
    .maybeSingle()

  let dealId = existing?.id
  if (!dealId) {
    const { data } = await supabase
      .from("deals")
      .insert({
        organisation_id: org,
        kind: item.partner_id ? "upsell" : "new",
        title: item.partner_id ? `${name}: ${SIGNAL_LABELS[item.signal as Signal].toLowerCase()} opportunity` : `${name} partnership`,
        partner_id: item.partner_id,
        prospect_id: item.prospect_id,
        stage: "lead",
        next_step: item.suggested_action?.slice(0, 200),
        next_step_due: addDays(today, 5),
        owner_name: who,
        source: `Intelligence: ${item.title}`.slice(0, 300),
      })
      .select("id")
      .single()
    dealId = data?.id
  } else if (item.suggested_action) {
    await supabase
      .from("deals")
      .update({ next_step: item.suggested_action.slice(0, 200), next_step_due: addDays(today, 5), updated_at: new Date().toISOString() })
      .eq("id", dealId)
  }
  if (!dealId) return
  await supabase.from("deal_activities").insert({
    organisation_id: org,
    deal_id: dealId,
    kind: "system",
    body: `From the news: ${item.title}`,
    created_by: who,
  })
  await supabase.from("intel_items").update({ status: "actioned", deal_id: dealId }).eq("id", itemId)
  refresh()
  redirect(`/pipeline/${dealId}`)
}

export async function addProspect(_prev: FormState, fd: FormData): Promise<FormState> {
  const { org } = await ctx()
  const name = str(fd, "name", 120)
  if (!name) return { ok: false, message: "Type the company's name." }
  const em = readEmail(fd, "contact_email")
  if (!em.ok) return { ok: false, message: "The contact email doesn't look right." }
  const linkedin = optStr(fd, "linkedin_url", 300)
  if (linkedin && !/^https:\/\/([a-z]+\.)?linkedin\.com\//i.test(linkedin)) return { ok: false, message: "The LinkedIn link should start with https://www.linkedin.com/" }
  const supabase = createAdminClient()
  const { data: dupe } = await supabase.from("prospects").select("id").eq("organisation_id", org).ilike("name", name).maybeSingle()
  if (dupe) return { ok: false, message: `${name} is already on the list.` }
  const { data, error } = await supabase
    .from("prospects")
    .insert({
      organisation_id: org,
      name,
      website: optStr(fd, "website", 200),
      sector: optStr(fd, "sector", 80),
      contact_name: optStr(fd, "contact_name", 80),
      contact_email: em.value,
      linkedin_url: linkedin,
      news_query: optStr(fd, "news_query", 150),
    })
    .select("id")
    .single()
  if (error || !data) return { ok: false, message: "Couldn't save. Try again." }
  const r = await refreshIntel(org, { prospectId: data.id, limit: 1 }).catch(() => null)
  refresh()
  return { ok: true, message: `${name} added${r?.found ? `, with ${r.found} news ${r.found === 1 ? "item" : "items"}` : ". No recent news yet"}.` }
}

export async function updateWatch(kind: "partner" | "prospect", id: string, _prev: FormState, fd: FormData): Promise<FormState> {
  const { org } = await ctx()
  await createAdminClient()
    .from(kind === "partner" ? "partners" : "prospects")
    .update({ watch_news: fd.get("watch_news") === "on", news_query: optStr(fd, "news_query", 150) })
    .eq("id", id)
    .eq("organisation_id", org)
  refresh()
  return { ok: true, message: "Saved." }
}
