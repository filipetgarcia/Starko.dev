// Instant emails: a new ticket or hospitality request to the ticketing team, the decision back to the partner,
// and a moved kick-off to the people it affects. Each is off until the club switches it on,
// and none of them can break the action that triggered it.

import { fmtDateTime } from "@/lib/format"
import { emailConfigured, getSettings, log, renderEmail, siteUrl, sendEmail, type Email } from "@/lib/notifications"
import { createAdminClient } from "@/lib/supabase/admin"
import { setRequestTz } from "@/lib/tz"

const CHANNEL_LABELS: Record<string, string> = {
  hub: "their partner hub",
  email: "email",
  phone: "phone",
  in_person: "in person",
  inbox: "a forwarded email",
  other: "another route",
}

async function orgInfo(org: string) {
  const { data } = await createAdminClient().from("organisations").select("name, timezone").eq("id", org).single()
  setRequestTz(data?.timezone)
  return { name: data?.name ?? "Your club" }
}

async function loadRequest(org: string, requestId: string) {
  const { data } = await createAdminClient()
    .from("allocation_requests")
    .select("id, quantity, status, note, channel, raised_by, decided_by, partner_id, allocations(label, kind, guests_per_unit), fixtures(opponent, kickoff), partners(name, contact_name, contact_email)")
    .eq("id", requestId)
    .eq("organisation_id", org)
    .maybeSingle()
  return data as unknown as {
    id: string
    quantity: number
    status: string
    note: string | null
    channel: string | null
    raised_by: string | null
    decided_by: string | null
    partner_id: string
    allocations: { label: string; kind: string; guests_per_unit: number } | null
    fixtures: { opponent: string; kickoff: string } | null
    partners: { name: string; contact_name: string | null; contact_email: string | null } | null
  } | null
}

// The email the ticketing team gets. Also used for the preview on the Notifications page.
export function requestAlertEmail(r: NonNullable<Awaited<ReturnType<typeof loadRequest>>>, to: string[]): Email {
  const what = `${r.quantity} × ${r.allocations?.label ?? "tickets"}`
  const match = r.fixtures ? `vs ${r.fixtures.opponent}, ${fmtDateTime(r.fixtures.kickoff)}` : "No specific match"
  const via = r.channel ? CHANNEL_LABELS[r.channel] ?? r.channel : "their partner hub"
  return {
    to,
    subject: `${r.status === "confirmed" ? "Confirmed" : "New request"}: ${what} for ${r.partners?.name ?? "a partner"}`,
    intro:
      r.status === "confirmed"
        ? `${r.raised_by ?? "The partnerships team"} has confirmed this booking. Please issue the tickets or add it to the hospitality list.`
        : `${r.partners?.name ?? "A partner"} has asked for ${what}. It came in by ${via}${r.raised_by ? ` and was logged by ${r.raised_by}` : ""}.`,
    sections: [
      {
        title: "Details",
        lines: [
          `Partner: ${r.partners?.name ?? "–"}`,
          `What: ${what}${(r.allocations?.guests_per_unit ?? 1) > 1 ? ` (${r.quantity * (r.allocations?.guests_per_unit ?? 1)} guests)` : ""}`,
          `Match: ${match}`,
          ...(r.note ? [`Note: ${r.note}`] : []),
          ...(r.partners?.contact_name ? [`Contact: ${r.partners.contact_name}${r.partners.contact_email ? `, ${r.partners.contact_email}` : ""}`] : []),
        ],
      },
    ],
    button: siteUrl() ? { label: r.status === "confirmed" ? "Open in Starko" : "Confirm or decline", url: `${siteUrl()}/partners/${r.partner_id}#tickets` } : undefined,
  }
}

export async function alertNewRequest(org: string, requestId: string) {
  try {
    if (!emailConfigured()) return
    const settings = await getSettings(org)
    if (!settings.ticketing_alerts || !settings.ticketing_recipients.length) return
    const [{ name }, r] = await Promise.all([orgInfo(org), loadRequest(org, requestId)])
    if (!r) return
    const email = requestAlertEmail(r, settings.ticketing_recipients)
    const { html, text } = renderEmail(email, name)
    const result = await sendEmail(email.to, email.subject, html, text)
    await log(org, "ticketing_alert", email.to.join(", "), email.subject, result, r.partner_id)
  } catch {
    // An alert failing must never undo the request.
  }
}

export async function alertRequestDecision(org: string, requestId: string) {
  try {
    if (!emailConfigured()) return
    const settings = await getSettings(org)
    const [{ name }, r] = await Promise.all([orgInfo(org), loadRequest(org, requestId)])
    if (!r || r.status === "requested") return
    // The ticketing team hears about confirmations so they can issue tickets.
    if (settings.ticketing_alerts && settings.ticketing_recipients.length && r.status === "confirmed") {
      const email = requestAlertEmail(r, settings.ticketing_recipients)
      const { html, text } = renderEmail(email, name)
      await log(org, "ticketing_alert", email.to.join(", "), email.subject, await sendEmail(email.to, email.subject, html, text), r.partner_id)
    }
    // And the partner hears back.
    if (settings.partner_request_updates && r.partners?.contact_email) {
      const what = `${r.quantity} × ${r.allocations?.label ?? "tickets"}`
      const email: Email = {
        to: [r.partners.contact_email],
        subject: r.status === "confirmed" ? `Confirmed: ${what}` : `About your request for ${what}`,
        intro:
          r.status === "confirmed"
            ? `Hi ${r.partners.contact_name?.split(" ")[0] ?? "there"}, your request${r.fixtures ? ` for ${r.fixtures.opponent} (${fmtDateTime(r.fixtures.kickoff)})` : ""} is confirmed.${(r.allocations?.kind ?? "") === "hospitality" || (r.allocations?.kind ?? "") === "tickets" ? " Add your guests' names in your partner hub." : ""}`
            : `Hi ${r.partners.contact_name?.split(" ")[0] ?? "there"}, we can't confirm your request${r.fixtures ? ` for ${r.fixtures.opponent}` : ""} this time. We'll be in touch about alternatives.`,
        sections: [],
      }
      const { html, text } = renderEmail(email, name)
      await log(org, "request_update", email.to[0], email.subject, await sendEmail(email.to, email.subject, html, text), r.partner_id)
    }
  } catch {
    // Never block the decision.
  }
}

// A moved kick-off: the team and ticketing hear straight away; partners with bookings or deliverables, if switched on.
export async function alertFixtureChange(org: string, changeId: string) {
  try {
    const supabase = createAdminClient()
    const { data: change } = await supabase
      .from("fixture_changes")
      .select("id, fixture_id, old_kickoff, new_kickoff, moved_items, fixtures(opponent, is_home)")
      .eq("id", changeId)
      .eq("organisation_id", org)
      .maybeSingle()
    if (!change || !emailConfigured()) return
    const settings = await getSettings(org)
    const { name } = await orgInfo(org)
    const fx = change.fixtures as unknown as { opponent: string; is_home: boolean } | null
    const title = `${fx?.is_home === false ? "at" : "vs"} ${fx?.opponent ?? "a match"}`
    const moved = `${fmtDateTime(change.old_kickoff)} → ${fmtDateTime(change.new_kickoff)}`
    let notified = 0

    const staff = [...new Set([...(settings.fixture_change_alerts ? settings.staff_recipients : []), ...(settings.fixture_change_alerts ? settings.ticketing_recipients : [])])]
    const [{ data: requests }, { data: obligations }] = await Promise.all([
      supabase.from("allocation_requests").select("partner_id, quantity, allocations(label)").eq("fixture_id", change.fixture_id).neq("status", "declined"),
      supabase.from("obligations").select("partner_id").eq("fixture_id", change.fixture_id).neq("status", "delivered"),
    ])
    if (staff.length) {
      const bookings = ((requests ?? []) as unknown as { partner_id: string; quantity: number; allocations: { label: string } | null }[]).length
      const email: Email = {
        to: staff,
        subject: `Moved: ${title}`,
        intro: `Kick-off has moved: ${moved}.`,
        sections: [
          {
            title: "What Starko updated",
            lines: [
              `${change.moved_items} deliverable and activation dates moved with the match`,
              `${bookings} ticket and hospitality ${bookings === 1 ? "booking is" : "bookings are"} on this match`,
              "Guest-name deadlines follow the new kick-off automatically",
            ],
          },
        ],
        button: siteUrl() ? { label: "Open the match", url: `${siteUrl()}/fixtures/${change.fixture_id}` } : undefined,
      }
      const { html, text } = renderEmail(email, name)
      await log(org, "fixture_change", staff.join(", "), email.subject, await sendEmail(staff, email.subject, html, text))
      notified += staff.length
    }

    if (settings.fixture_change_partners) {
      const ids = [...new Set([...(requests ?? []).map((r) => r.partner_id), ...(obligations ?? []).map((o) => o.partner_id).filter(Boolean)])] as string[]
      if (ids.length) {
        const { data: partners } = await supabase.from("partners").select("id, name, contact_name, contact_email").in("id", ids).not("contact_email", "is", null)
        for (const p of partners ?? []) {
          const email: Email = {
            to: [p.contact_email!],
            subject: `Kick-off moved: ${title}`,
            intro: `Hi ${p.contact_name?.split(" ")[0] ?? "there"}, ${title} has moved: ${moved}. Your tickets, hospitality and deadlines for this match have moved with it.`,
            sections: [],
          }
          const { html, text } = renderEmail(email, name)
          await log(org, "fixture_change", email.to[0], email.subject, await sendEmail(email.to, email.subject, html, text), p.id)
          notified++
        }
      }
    }
    if (notified) await supabase.from("fixture_changes").update({ notified }).eq("id", change.id)
  } catch {
    // Never block the change.
  }
}

export { loadRequest }
