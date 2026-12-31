"use server"

import { revalidatePath } from "next/cache"
import { after } from "next/server"
import { redirect } from "next/navigation"

import { analyseEmail, type InboxContext } from "@/lib/ai"
import { aiKeyFor } from "@/lib/ai-settings"
import { getAllocations } from "@/lib/partners"
import { createAdminClient } from "@/lib/supabase/admin"
import { getActionWorkspace } from "@/lib/workspace"
import { alertNewRequest } from "@/lib/alerts"

async function context() {
  const workspace = await getActionWorkspace()
  const org = workspace.organisation
  if (!org) throw new Error("No workspace")
  return { org, user: workspace.displayName }
}

function refresh(messageId?: string) {
  revalidatePath("/inbox")
  revalidatePath("/overview")
  if (messageId) revalidatePath(`/inbox/${messageId}`)
}

// Stand-in for a real mailbox connection: paste an email in to process it.
export async function addMessage(formData: FormData) {
  const { org } = await context()
  const from_email = String(formData.get("from_email") ?? "").trim()
  const subject = String(formData.get("subject") ?? "").trim()
  const body = String(formData.get("body") ?? "").trim()
  if (!from_email || !subject || !body) return
  const { data } = await createAdminClient()
    .from("inbox_messages")
    .insert({
      organisation_id: org.id,
      from_name: String(formData.get("from_name") ?? "").trim() || null,
      from_email: from_email.slice(0, 200),
      subject: subject.slice(0, 300),
      body: body.slice(0, 20000),
    })
    .select("id")
    .single()
  if (!data) return
  await runAnalysis(org.id, org.name, data.id)
  refresh()
  redirect(`/inbox/${data.id}`)
}

export async function processMessage(formData: FormData) {
  const { org } = await context()
  const id = String(formData.get("messageId") ?? "")
  await runAnalysis(org.id, org.name, id)
  refresh(id)
}

export async function processAll() {
  const { org } = await context()
  const { data } = await createAdminClient().from("inbox_messages").select("id").eq("organisation_id", org.id).eq("status", "new")
  for (const m of data ?? []) await runAnalysis(org.id, org.name, m.id)
  refresh()
}

async function runAnalysis(orgId: string, orgName: string, messageId: string) {
  const supabase = createAdminClient()
  const workspace = await getActionWorkspace()
  const { data: message } = await supabase
    .from("inbox_messages")
    .select("id, from_name, from_email, subject, body")
    .eq("id", messageId)
    .eq("organisation_id", orgId)
    .maybeSingle()
  if (!message) return

  const [partnersRes, fixturesRes] = await Promise.all([
    supabase.from("partners").select("id, name, contact_name, contact_email").eq("organisation_id", orgId),
    supabase
      .from("fixtures")
      .select("id, opponent, kickoff")
      .eq("organisation_id", orgId)
      .eq("is_home", true)
      .gte("kickoff", new Date().toISOString())
      .order("kickoff")
      .limit(6),
  ])
  const partners = partnersRes.data ?? []
  const fixtures = fixturesRes.data ?? []

  // Match the sender to a partner first, so the AI gets that partner's context
  const domain = message.from_email.split("@")[1]?.toLowerCase()
  const sender =
    partners.find((p) => p.contact_email?.toLowerCase() === message.from_email.toLowerCase()) ??
    partners.find((p) => p.contact_email?.split("@")[1]?.toLowerCase() === domain)

  let partnerContext: InboxContext["partnerContext"] = null
  if (sender) {
    const [allocations, obligationsRes, assetsRes] = await Promise.all([
      getAllocations(orgId, sender.id),
      supabase.from("obligations").select("title, due_date").eq("partner_id", sender.id).neq("status", "delivered").order("due_date").limit(10),
      supabase.from("assets").select("title, channel").eq("partner_id", sender.id).eq("lifecycle", "live").limit(20),
    ])
    partnerContext = {
      name: sender.name,
      allocations: allocations.map((a) => ({ label: a.label, remaining: a.remaining, total: a.total })),
      openObligations: obligationsRes.data ?? [],
      liveAssets: (assetsRes.data ?? []).map((a) => ({ title: a.title ?? "Asset", channel: a.channel })),
    }
  }

  const analysis = await analyseEmail(message, {
    clubName: orgName,
    userName: workspace.displayName,
    today: new Date().toISOString().slice(0, 10),
    partners,
    fixtures: fixtures.map((f) => ({ opponent: f.opponent, date: f.kickoff.slice(0, 10) })),
    partnerContext,
  }, await aiKeyFor(orgId))

  const partner = partners.find((p) => p.name === analysis.partner_name) ?? sender ?? null
  const validDate = (d?: string | null) => (d && /^\d{4}-\d{2}-\d{2}$/.test(d) ? d : null)

  await supabase.from("inbox_actions").delete().eq("message_id", message.id).eq("status", "suggested")
  if (analysis.actions.length) {
    await supabase.from("inbox_actions").insert(
      analysis.actions.map((a) => ({
        organisation_id: orgId,
        message_id: message.id,
        partner_id: partner?.id ?? null,
        fixture_id: fixtures.find((f) => f.opponent === a.fixture_opponent)?.id ?? null,
        kind: a.kind,
        title: a.title.slice(0, 300),
        detail: a.detail?.slice(0, 1000) ?? null,
        due_date: validDate(a.due_date),
        quantity: a.quantity && a.quantity > 0 ? Math.floor(a.quantity) : null,
      }))
    )
  }
  await supabase
    .from("inbox_messages")
    .update({
      status: "processed",
      partner_id: partner?.id ?? null,
      category: analysis.category,
      summary: analysis.summary,
      draft_reply: analysis.draft_reply,
      processed_by: analysis.processed_by,
      processed_at: new Date().toISOString(),
    })
    .eq("id", message.id)
}

// Accepting an action writes it into the platform: an obligation, a ticket request, a hub link or a task.
export async function acceptAction(formData: FormData) {
  const { org } = await context()
  const supabase = createAdminClient()
  const { data: action } = await supabase
    .from("inbox_actions")
    .select("id, message_id, partner_id, fixture_id, kind, title, detail, due_date, quantity, inbox_messages(category)")
    .eq("id", String(formData.get("actionId") ?? ""))
    .eq("organisation_id", org.id)
    .maybeSingle()
  if (!action) return

  let status: "accepted" | "done" = "accepted"
  const category = (action.inbox_messages as unknown as { category: string | null } | null)?.category

  if (action.kind === "obligation") {
    await supabase.from("obligations").insert({
      organisation_id: org.id,
      partner_id: action.partner_id,
      fixture_id: action.fixture_id,
      source: category === "league" ? "league" : "contract",
      title: action.title,
      requires_asset: /led|screen|artwork|logo|social/i.test(action.title),
      placement: /led/i.test(action.title) ? "led" : /in-bowl|screen/i.test(action.title) ? "in_bowl" : "other",
      due_date: action.due_date ?? new Date().toISOString().slice(0, 10),
    })
    status = "done"
  } else if (action.kind === "allocation_request" && action.partner_id) {
    const allocations = await getAllocations(org.id, action.partner_id)
    const target = allocations.find((a) => a.kind === "tickets") ?? allocations[0]
    if (target) {
      const { data: created } = await supabase
        .from("allocation_requests")
        .insert({
          organisation_id: org.id,
          allocation_id: target.id,
          partner_id: action.partner_id,
          fixture_id: action.fixture_id,
          quantity: action.quantity ?? 1,
          note: action.detail,
          requested_by: "inbox",
          channel: "inbox",
        })
        .select("id")
        .single()
      if (created) after(() => alertNewRequest(org.id, created.id))
      status = "done"
    }
  } else if (action.kind === "asset_request" && action.partner_id) {
    const { data: link } = await supabase
      .from("upload_links")
      .select("id")
      .eq("organisation_id", org.id)
      .eq("partner_id", action.partner_id)
      .neq("status", "revoked")
      .gt("expires_at", new Date().toISOString())
      .limit(1)
      .maybeSingle()
    if (!link) {
      await supabase
        .from("upload_links")
        .insert({ organisation_id: org.id, partner_id: action.partner_id, expires_at: new Date(Date.now() + 365 * 86_400_000).toISOString() })
    }
  } else if (action.kind === "activation" && action.partner_id) {
    await supabase.from("inbox_actions").update({ status: "done" }).eq("id", action.id)
    refresh(action.message_id)
    redirect(`/activations?partner=${action.partner_id}`)
  }

  await supabase.from("inbox_actions").update({ status }).eq("id", action.id)
  revalidatePath("/partners")
  if (action.partner_id) revalidatePath(`/partners/${action.partner_id}`)
  refresh(action.message_id)
}

export async function setActionStatus(formData: FormData) {
  const { org } = await context()
  const status = String(formData.get("status"))
  if (!["dismissed", "done", "accepted", "suggested"].includes(status)) return
  const id = String(formData.get("actionId") ?? "")
  const { data } = await createAdminClient()
    .from("inbox_actions")
    .update({ status })
    .eq("id", id)
    .eq("organisation_id", org.id)
    .select("message_id")
    .maybeSingle()
  refresh(data?.message_id)
}

export async function saveDraft(formData: FormData) {
  const { org } = await context()
  const id = String(formData.get("messageId") ?? "")
  await createAdminClient()
    .from("inbox_messages")
    .update({ draft_reply: String(formData.get("draft") ?? "").slice(0, 10000) })
    .eq("id", id)
    .eq("organisation_id", org.id)
  refresh(id)
}

export async function setMessageStatus(formData: FormData) {
  const { org } = await context()
  const id = String(formData.get("messageId") ?? "")
  const status = String(formData.get("status"))
  if (!["processed", "done"].includes(status)) return
  await createAdminClient().from("inbox_messages").update({ status }).eq("id", id).eq("organisation_id", org.id)
  refresh(id)
}
