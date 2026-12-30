import type { Metadata } from "next"

import { ActionForm, Field } from "@/components/action-form"
import { Empty, inputClass, PageHeader, Section } from "@/components/page-header"
import { fmtDateTime } from "@/lib/format"
import {
  buildPartnerReminders,
  buildStaffDigest,
  emailConfigured,
  getSettings,
  renderEmail,
} from "@/lib/notifications"
import { createAdminClient } from "@/lib/supabase/admin"
import { atLeast, getWorkspace } from "@/lib/workspace"

import { saveNotificationSettings, sendTestDigest } from "./actions"

export const metadata: Metadata = { title: "Notifications" }

const KIND = { staff_digest: "Daily summary", partner_reminder: "Partner reminder", test: "Test" } as const

function EmailPreview({ html, title }: { html: string; title: string }) {
  return (
    <iframe
      title={title}
      srcDoc={html}
      sandbox=""
      className="h-[28rem] w-full rounded-lg border bg-white"
    />
  )
}

export default async function NotificationsPage() {
  const workspace = await getWorkspace()
  const org = workspace.organisation!.id
  const settings = await getSettings(org)
  const [digest, partners, logRes] = await Promise.all([
    buildStaffDigest(org, settings.staff_recipients),
    buildPartnerReminders(org, settings),
    createAdminClient()
      .from("notification_log")
      .select("id, kind, recipient, subject, status, error, created_at")
      .eq("organisation_id", org)
      .order("created_at", { ascending: false })
      .limit(15),
  ])
  const digestHtml = renderEmail(digest.email, digest.orgName).html
  const canEdit = atLeast(workspace.role, "admin")
  const sendable = partners.reminders.filter((r) => !r.skipReason)

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Notifications"
        description="A morning summary for your team, and reminders to partners about what they still owe. Both are off until you switch them on, and run once a day at about 7am."
      />

      {!emailConfigured() && (
        <p className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          Email sending isn&apos;t connected yet, so nothing will be sent even if switched on. You can still set things up and
          preview exactly what would go out.
        </p>
      )}

      <Section title="Settings" description={settings.updated_by ? `Last changed by ${settings.updated_by}` : undefined}>
        <ActionForm action={saveNotificationSettings} submitLabel="Save settings">
          <fieldset disabled={!canEdit} className="flex flex-col gap-4">
            <div className="flex flex-col gap-2">
              <label className="flex items-center gap-2 text-sm font-medium">
                <input type="checkbox" name="staff_digest" defaultChecked={settings.staff_digest} />
                Send the team a daily summary
              </label>
              <Field label="Who gets it" hint="Emails separated by commas. It's skipped on days with nothing to report.">
                <input name="staff_recipients" defaultValue={settings.staff_recipients.join(", ")} className={inputClass} />
              </Field>
            </div>
            <div className="flex flex-col gap-2">
              <label className="flex items-center gap-2 text-sm font-medium">
                <input type="checkbox" name="partner_reminders" defaultChecked={settings.partner_reminders} />
                Remind partners about artwork, to-dos and proof to sign off
              </label>
              <div className="flex flex-col gap-2 sm:flex-row">
                <Field label="Look ahead (days)" hint="Remind about anything due within this many days.">
                  <input name="reminder_lead_days" type="number" min={1} max={30} defaultValue={settings.reminder_lead_days} className={inputClass} />
                </Field>
                <Field label="At most every (days)" hint="So nobody is chased every day.">
                  <input name="reminder_gap_days" type="number" min={1} max={14} defaultValue={settings.reminder_gap_days} className={inputClass} />
                </Field>
              </div>
            </div>
          </fieldset>
        </ActionForm>
        {!canEdit && <p className="mt-2 text-xs text-muted-foreground">Only admins can change these.</p>}
      </Section>

      <Section
        title="Today's team summary"
        description={`${digest.email.subject}. This is what the team would get this morning.`}
        actions={
          canEdit && emailConfigured() ? (
            <ActionForm action={sendTestDigest} submitLabel="Send it to me" variant="outline" className="flex items-center gap-2">
              {null}
            </ActionForm>
          ) : undefined
        }
      >
        <EmailPreview html={digestHtml} title="Team summary preview" />
      </Section>

      <Section
        title="Partner reminders today"
        description={
          partners.reminders.length
            ? `${sendable.length} of ${partners.reminders.length} partners with something due would get one${settings.partner_reminders ? "" : " if switched on"}.`
            : "No partner has anything due in the look-ahead window."
        }
        flush
      >
        {partners.reminders.length ? (
          <ul className="divide-y">
            {partners.reminders.map((r) => (
              <li key={r.partnerId}>
                <details>
                  <summary className="flex cursor-pointer flex-wrap items-center justify-between gap-2 px-4 py-3 text-sm hover:bg-muted/50">
                    <span className="font-medium">{r.partnerName}</span>
                    <span className={r.skipReason ? "text-muted-foreground" : "text-emerald-700"}>
                      {r.skipReason ? `Won't send: ${r.skipReason}` : `To ${r.email.to.join(", ")}`}
                    </span>
                  </summary>
                  <div className="border-t px-4 py-4">
                    <EmailPreview html={renderEmail(r.email, partners.orgName).html} title={`Reminder to ${r.partnerName}`} />
                  </div>
                </details>
              </li>
            ))}
          </ul>
        ) : (
          <Empty>Nothing to remind anyone about.</Empty>
        )}
      </Section>

      <Section title="Sent" flush>
        {logRes.data?.length ? (
          <ul className="divide-y">
            {logRes.data.map((l) => (
              <li key={l.id} className="flex flex-col gap-0.5 px-4 py-3 text-sm sm:flex-row sm:items-center sm:justify-between">
                <span className="min-w-0 truncate">
                  <span className="font-medium">{KIND[l.kind as keyof typeof KIND]}</span>
                  <span className="text-muted-foreground"> · {l.recipient}</span>
                </span>
                <span className={l.status === "sent" ? "text-muted-foreground" : "text-destructive"} title={l.error ?? undefined}>
                  {l.status === "sent" ? "Sent" : "Failed"} · {fmtDateTime(l.created_at)}
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <Empty>Nothing sent yet.</Empty>
        )}
      </Section>
    </div>
  )
}
