import { addDays, fmtDate, fmtDay, plural, todayIso } from "@/lib/format"
import { refreshIntel } from "@/lib/intel"
import { formatMoney } from "@/lib/money"
import { setRequestTz } from "@/lib/tz"
import { ensureRenewals } from "@/lib/pipeline"
import { createAdminClient } from "@/lib/supabase/admin"
import { getUploadItems } from "@/lib/upload-links"

export type NotificationSettings = {
  staff_digest: boolean
  staff_recipients: string[]
  partner_reminders: boolean
  reminder_lead_days: number
  reminder_gap_days: number
  ticketing_alerts: boolean
  ticketing_recipients: string[]
  partner_request_updates: boolean
  fixture_change_alerts: boolean
  fixture_change_partners: boolean
  updated_at?: string
  updated_by?: string | null
}

export const DEFAULT_SETTINGS: NotificationSettings = {
  staff_digest: false,
  staff_recipients: [],
  partner_reminders: false,
  reminder_lead_days: 7,
  reminder_gap_days: 3,
  ticketing_alerts: false,
  ticketing_recipients: [],
  partner_request_updates: false,
  fixture_change_alerts: false,
  fixture_change_partners: false,
}

export const emailConfigured = () => Boolean(process.env.RESEND_API_KEY && process.env.NOTIFY_FROM)

export function siteUrl() {
  const raw = process.env.NEXT_PUBLIC_SITE_URL ?? (process.env.VERCEL_URL ? `https://${process.env.VERCEL_URL}` : "")
  return raw.replace(/\/$/, "")
}

export async function getSettings(org: string): Promise<NotificationSettings> {
  const { data } = await createAdminClient().from("notification_settings").select("*").eq("organisation_id", org).maybeSingle()
  return data ? { ...DEFAULT_SETTINGS, ...data } : DEFAULT_SETTINGS
}

// ── Email building ────────────────────────────────────────────

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!)

export type EmailSection = { title: string; lines: string[]; more?: number }

export type Email = { to: string[]; subject: string; intro: string; sections: EmailSection[]; button?: { label: string; url: string } }

export function renderEmail(email: Email, orgName: string) {
  const sections = email.sections
    .map(
      (s) => `
      <tr><td style="padding:16px 0 4px;font:600 14px/1.4 system-ui,sans-serif;color:#111">${esc(s.title)}</td></tr>
      ${s.lines.map((l) => `<tr><td style="padding:3px 0;font:14px/1.5 system-ui,sans-serif;color:#333">• ${esc(l)}</td></tr>`).join("")}
      ${s.more ? `<tr><td style="padding:3px 0;font:13px/1.5 system-ui,sans-serif;color:#777">…and ${s.more} more</td></tr>` : ""}`
    )
    .join("")
  const button = email.button
    ? `<tr><td style="padding:20px 0 0"><a href="${esc(email.button.url)}" style="display:inline-block;background:#1f6f6b;color:#fff;text-decoration:none;font:600 14px system-ui,sans-serif;padding:10px 16px;border-radius:8px">${esc(email.button.label)}</a></td></tr>`
    : ""
  const html = `<!doctype html><html><body style="margin:0;background:#f5f5f4;padding:24px">
  <table role="presentation" width="100%" style="max-width:560px;margin:0 auto;background:#fff;border-radius:12px;padding:24px">
    <tr><td style="font:13px system-ui,sans-serif;color:#777">${esc(orgName)}</td></tr>
    <tr><td style="padding:4px 0 8px;font:600 20px/1.3 system-ui,sans-serif;color:#111">${esc(email.subject)}</td></tr>
    <tr><td style="font:14px/1.5 system-ui,sans-serif;color:#333">${esc(email.intro)}</td></tr>
    ${sections}${button}
    <tr><td style="padding:24px 0 0;font:12px system-ui,sans-serif;color:#999">Sent by Starko for ${esc(orgName)}.</td></tr>
  </table></body></html>`
  const text = [
    email.subject,
    "",
    email.intro,
    ...email.sections.flatMap((s) => ["", s.title, ...s.lines.map((l) => `- ${l}`), ...(s.more ? [`...and ${s.more} more`] : [])]),
    ...(email.button ? ["", `${email.button.label}: ${email.button.url}`] : []),
  ].join("\n")
  return { html, text }
}

const top = (lines: string[], n = 8): Pick<EmailSection, "lines" | "more"> => ({
  lines: lines.slice(0, n),
  more: lines.length > n ? lines.length - n : undefined,
})

// ── Staff digest: what needs doing, for the club's team ───────

export async function buildStaffDigest(org: string, recipients: string[]) {
  const supabase = createAdminClient()
  const today = todayIso()
  const week = addDays(today, 7)
  const fortnight = addDays(today, 14)

  const [orgRes, obligationsRes, requestsRes, proofRes, inboxRes, stepsRes, fixtureRes, dealsRes, intelRes, paymentsRes] = await Promise.all([
    supabase.from("organisations").select("name, currency").eq("id", org).single(),
    supabase
      .from("obligations")
      .select("title, due_date, requires_asset, asset_id, partners(name), fixtures(opponent)")
      .eq("organisation_id", org)
      .neq("status", "delivered")
      .lte("due_date", fortnight)
      .order("due_date"),
    supabase
      .from("allocation_requests")
      .select("quantity, partners(name), allocations(label)")
      .eq("organisation_id", org)
      .eq("status", "requested"),
    supabase
      .from("proof")
      .select("title, partner_comment, obligations(title, partners(name))")
      .eq("organisation_id", org)
      .eq("partner_status", "queried"),
    supabase.from("inbox_actions").select("id", { count: "exact", head: true }).eq("organisation_id", org).eq("status", "suggested"),
    supabase
      .from("activation_steps")
      .select("title, due_date, activations!inner(title, status)")
      .eq("organisation_id", org)
      .eq("owner", "club")
      .is("done_at", null)
      .lte("due_date", addDays(today, 3))
      .neq("activations.status", "cancelled")
      .order("due_date"),
    supabase
      .from("fixtures")
      .select("opponent, kickoff")
      .eq("organisation_id", org)
      .gte("kickoff", new Date().toISOString())
      .order("kickoff")
      .limit(1)
      .maybeSingle(),
    supabase
      .from("deals")
      .select("next_step, next_step_due, partners(name), prospects(name)")
      .eq("organisation_id", org)
      .in("stage", ["lead", "contacted", "meeting", "proposal", "negotiation"])
      .not("next_step", "is", null)
      .lte("next_step_due", today)
      .order("next_step_due"),
    supabase
      .from("intel_items")
      .select("title, signal, partners(name), prospects(name)")
      .eq("organisation_id", org)
      .eq("status", "new")
      .gte("created_at", `${addDays(today, -1)}T07:00:00Z`)
      .order("published_at", { ascending: false }),
    supabase
      .from("contract_payments")
      .select("amount, due_date, status, partners(name)")
      .eq("organisation_id", org)
      .neq("status", "paid")
      .lte("due_date", addDays(today, 7))
      .order("due_date"),
  ])

  type Ob = { title: string; due_date: string; requires_asset: boolean; asset_id: string | null; partners: { name: string } | null; fixtures: { opponent: string } | null }
  const obligations = (obligationsRes.data ?? []) as unknown as Ob[]
  const label = (o: Ob) => `${o.partners?.name ?? "League"}: ${o.title}${o.fixtures ? ` (vs ${o.fixtures.opponent})` : ""}`
  const overdue = obligations.filter((o) => o.due_date < today)
  const dueSoon = obligations.filter((o) => o.due_date >= today && o.due_date <= week)
  const artwork = obligations.filter((o) => o.due_date >= today && o.requires_asset && !o.asset_id)

  const sections: EmailSection[] = []
  if (overdue.length)
    sections.push({ title: `Overdue (${overdue.length})`, ...top(overdue.map((o) => `${label(o)}, was due ${fmtDate(o.due_date)}`)) })
  if (dueSoon.length)
    sections.push({ title: `Due in the next 7 days (${dueSoon.length})`, ...top(dueSoon.map((o) => `${label(o)}, ${fmtDay(o.due_date)}`)) })
  if (artwork.length)
    sections.push({ title: `Still waiting for artwork (${artwork.length})`, ...top(artwork.map((o) => `${label(o)}, needed by ${fmtDay(o.due_date)}`)) })
  type Step = { title: string; due_date: string; activations: { title: string } }
  const steps = (stepsRes.data ?? []) as unknown as Step[]
  if (steps.length)
    sections.push({
      title: `Activation steps for the club (${steps.length})`,
      ...top(steps.map((s) => `${s.activations.title}: ${s.title}, ${s.due_date < today ? `overdue since ${fmtDate(s.due_date)}` : fmtDay(s.due_date)}`)),
    })
  type Req = { quantity: number; partners: { name: string } | null; allocations: { label: string } | null }
  const requests = (requestsRes.data ?? []) as unknown as Req[]
  if (requests.length)
    sections.push({
      title: `Requests to approve (${requests.length})`,
      ...top(requests.map((r) => `${r.partners?.name}: ${r.quantity} × ${r.allocations?.label ?? "allocation"}`)),
    })
  type Pr = { title: string | null; partner_comment: string | null; obligations: { title: string; partners: { name: string } | null } | null }
  const queried = (proofRes.data ?? []) as unknown as Pr[]
  if (queried.length)
    sections.push({
      title: `Proof queried by partners (${queried.length})`,
      ...top(queried.map((p) => `${p.obligations?.partners?.name}: ${p.obligations?.title}${p.partner_comment ? `: "${p.partner_comment}"` : ""}`)),
    })
  if (inboxRes.count) sections.push({ title: "Inbox", lines: [`${plural(inboxRes.count, "suggested action")} to review`] })
  type Co = { partners: { name: string } | null; prospects: { name: string } | null }
  const co = (x: Co) => x.partners?.name ?? x.prospects?.name ?? "Company"
  const deals = (dealsRes.data ?? []) as unknown as (Co & { next_step: string; next_step_due: string })[]
  if (deals.length)
    sections.push({
      title: `Pipeline steps due (${deals.length})`,
      ...top(deals.map((d) => `${co(d)}: ${d.next_step}${d.next_step_due < today ? `, due ${fmtDate(d.next_step_due)}` : ""}`)),
    })
  const news = (intelRes.data ?? []) as unknown as (Co & { title: string; signal: string })[]
  if (news.length) sections.push({ title: `In the news (${news.length})`, ...top(news.map((n) => `${co(n)}: ${n.title}`)) })
  type Pay = { amount: number; due_date: string; status: string; partners: { name: string } | null }
  const pays = (paymentsRes.data ?? []) as unknown as Pay[]
  const cur = orgRes.data?.currency ?? "GBP"
  if (pays.length)
    sections.push({
      title: `Payments overdue or due this week (${pays.length})`,
      ...top(
        pays.map(
          (p) =>
            `${p.partners?.name}: ${formatMoney(p.amount, cur)}, ${p.due_date < today ? `overdue since ${fmtDate(p.due_date)}` : `due ${fmtDay(p.due_date)}`}${p.status === "planned" ? " (not invoiced yet)" : ""}`
        )
      ),
    })

  const next = fixtureRes.data
  const total =
    overdue.length + dueSoon.length + artwork.length + steps.length + requests.length + queried.length + (inboxRes.count ?? 0) + deals.length + news.length + pays.length
  const email: Email = {
    to: recipients,
    subject: total ? `Today: ${plural(total, "thing")} to look at` : "Today: all clear",
    intro:
      (next ? `Next match: vs ${next.opponent}, ${fmtDay(next.kickoff)}. ` : "") +
      (total ? "Here's what needs attention." : "Nothing overdue or waiting on you."),
    sections,
    button: siteUrl() ? { label: "Open Starko", url: `${siteUrl()}/overview` } : undefined,
  }
  return { email, orgName: orgRes.data?.name ?? "", total }
}

// ── Partner reminders: what each partner still owes ───────────

export type PartnerReminder = {
  partnerId: string
  partnerName: string
  email: Email
  skipReason?: string
}

export async function buildPartnerReminders(org: string, settings: NotificationSettings) {
  const supabase = createAdminClient()
  const today = todayIso()
  const horizon = addDays(today, settings.reminder_lead_days)
  const [orgRes, partnersRes, linksRes, stepsRes, proofRes, logRes] = await Promise.all([
    supabase.from("organisations").select("id, name").eq("id", org).single(),
    supabase.from("partners").select("id, name, contact_name, contact_email").eq("organisation_id", org).order("name"),
    supabase
      .from("upload_links")
      .select("id, token, status, expires_at, partner_id, organisation_id")
      .eq("organisation_id", org)
      .neq("status", "revoked")
      .gt("expires_at", new Date().toISOString()),
    supabase
      .from("activation_steps")
      .select("title, due_date, activations!inner(title, partner_id, status)")
      .eq("organisation_id", org)
      .eq("owner", "partner")
      .is("done_at", null)
      .lte("due_date", horizon)
      .neq("activations.status", "cancelled"),
    supabase
      .from("proof")
      .select("id, obligations!inner(partner_id)")
      .eq("organisation_id", org)
      .eq("partner_status", "pending")
      .neq("shared_with_partner", false),
    supabase
      .from("notification_log")
      .select("partner_id, created_at")
      .eq("organisation_id", org)
      .eq("kind", "partner_reminder")
      .eq("status", "sent")
      .gte("created_at", new Date(Date.now() - settings.reminder_gap_days * 86_400_000).toISOString()),
  ])
  const orgName = orgRes.data?.name ?? ""
  const recentlyReminded = new Set((logRes.data ?? []).map((l) => l.partner_id))
  type Step = { title: string; due_date: string; activations: { title: string; partner_id: string } }
  const steps = (stepsRes.data ?? []) as unknown as Step[]
  type Pf = { obligations: { partner_id: string } }
  const proof = (proofRes.data ?? []) as unknown as Pf[]

  const reminders: PartnerReminder[] = []
  for (const p of partnersRes.data ?? []) {
    const link = (linksRes.data ?? []).find((l) => l.partner_id === p.id)
    const items = link
      ? (await getUploadItems({ link, organisation: { id: org, name: orgName }, partner: { id: p.id, name: p.name } })).filter(
          (i) => !i.current && i.due_date <= horizon
        )
      : []
    const mySteps = steps.filter((s) => s.activations.partner_id === p.id)
    const myProof = proof.filter((x) => x.obligations.partner_id === p.id).length
    if (!items.length && !mySteps.length && !myProof) continue

    const sections: EmailSection[] = []
    if (items.length)
      sections.push({
        title: "Artwork we need from you",
        ...top(items.map((i) => `${i.title}${i.fixture ? ` (vs ${i.fixture.opponent})` : ""}, by ${fmtDay(i.due_date)}${i.due_date < today ? ": now overdue" : ""}`)),
      })
    if (mySteps.length)
      sections.push({
        title: "To do for upcoming activations",
        ...top(mySteps.map((s) => `${s.activations.title}: ${s.title}, by ${fmtDay(s.due_date)}`)),
      })
    if (myProof) sections.push({ title: "Proof to sign off", lines: [`${plural(myProof, "item")} of proof from recent matches is ready for you to check`] })

    const first = p.contact_name?.split(" ")[0]
    const reminder: PartnerReminder = {
      partnerId: p.id,
      partnerName: p.name,
      email: {
        to: p.contact_email ? [p.contact_email] : [],
        subject: `${orgName}: ${items.length ? "artwork and " : ""}a few things for ${p.name}`,
        intro: `${first ? `Hi ${first}, h` : "H"}ere's what ${orgName} needs from you over the next ${settings.reminder_lead_days} days. Everything can be done from your partner hub, no login needed.`,
        sections,
        button: link && siteUrl() ? { label: "Open your partner hub", url: `${siteUrl()}/hub/${link.token}` } : undefined,
      },
    }
    if (!p.contact_email) reminder.skipReason = "No contact email"
    else if (!link) reminder.skipReason = "No partner hub link yet"
    else if (recentlyReminded.has(p.id)) reminder.skipReason = `Reminded in the last ${plural(settings.reminder_gap_days, "day")}`
    reminders.push(reminder)
  }
  return { reminders, orgName }
}

// ── Sending ───────────────────────────────────────────────────

export async function sendEmail(to: string[], subject: string, html: string, text: string) {
  if (!emailConfigured()) return { ok: false as const, error: "Email sending isn't set up (RESEND_API_KEY and NOTIFY_FROM)." }
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      from: process.env.NOTIFY_FROM,
      to,
      subject,
      html,
      text,
      ...(process.env.NOTIFY_REPLY_TO ? { reply_to: process.env.NOTIFY_REPLY_TO } : {}),
    }),
  })
  if (!res.ok) return { ok: false as const, error: `Email service said ${res.status}: ${(await res.text()).slice(0, 200)}` }
  return { ok: true as const }
}

export type LogKind = "staff_digest" | "partner_reminder" | "test" | "ticketing_alert" | "request_update" | "fixture_change"

export async function log(org: string, kind: LogKind, recipient: string, subject: string, result: { ok: boolean; error?: string }, partnerId?: string) {
  await createAdminClient().from("notification_log").insert({
    organisation_id: org,
    kind,
    partner_id: partnerId ?? null,
    recipient: recipient.slice(0, 500),
    subject: subject.slice(0, 300),
    status: result.ok ? "sent" : "failed",
    error: result.ok ? null : (result.error ?? "").slice(0, 500),
  })
}

export async function sendStaffDigest(org: string, recipients: string[], kind: "staff_digest" | "test" = "staff_digest") {
  const { email, orgName } = await buildStaffDigest(org, recipients)
  const { html, text } = renderEmail(email, orgName)
  const result = await sendEmail(recipients, email.subject, html, text)
  await log(org, kind, recipients.join(", "), email.subject, result)
  return result
}

// The daily run, for one organisation. Only does what the club has switched on.
export async function runDaily(org: string) {
  const { data: orgTz } = await createAdminClient().from("organisations").select("timezone").eq("id", org).single()
  setRequestTz(orgTz?.timezone)
  // News and renewals first, so the morning email includes them.
  const [intel, renewals] = await Promise.all([
    refreshIntel(org, { limit: 25 }).catch(() => ({ checked: 0, found: 0, errors: ["failed"] })),
    ensureRenewals(org).catch(() => 0),
  ])
  const settings = await getSettings(org)
  const out = { digest: "off", remindersSent: 0, remindersFailed: 0, newsChecked: intel.checked, newsFound: intel.found, renewalsAdded: renewals }
  if (settings.staff_digest && settings.staff_recipients.length) {
    const { total } = await buildStaffDigest(org, settings.staff_recipients)
    // Quiet days don't need an email.
    if (total) out.digest = (await sendStaffDigest(org, settings.staff_recipients)).ok ? "sent" : "failed"
    else out.digest = "nothing to send"
  }
  if (settings.partner_reminders) {
    const { reminders, orgName } = await buildPartnerReminders(org, settings)
    for (const r of reminders.filter((x) => !x.skipReason)) {
      const { html, text } = renderEmail(r.email, orgName)
      const result = await sendEmail(r.email.to, r.email.subject, html, text)
      await log(org, "partner_reminder", r.email.to.join(", "), r.email.subject, result, r.partnerId)
      if (result.ok) out.remindersSent++
      else out.remindersFailed++
    }
  }
  return out
}
