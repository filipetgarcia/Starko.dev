import type { Metadata } from "next"

import { ActionForm, Field } from "@/components/action-form"
import { PageHeader, Section, inputClass, selectClass } from "@/components/page-header"
import { CURRENCIES, CURRENCY_LABELS, formatMoney } from "@/lib/money"
import { TIMEZONES } from "@/lib/tz"
import { SPORTS } from "@/lib/sport"
import { createAdminClient } from "@/lib/supabase/admin"
import { atLeast, getWorkspace } from "@/lib/workspace"

import { saveClubSettings } from "./actions"

export const metadata: Metadata = { title: "Settings" }

export default async function SettingsPage() {
  const workspace = await getWorkspace()
  const { data: org } = await createAdminClient()
    .from("organisations")
    .select("name, currency, guest_cutoff_hours, timezone, sport, ai_enabled, news_enabled")
    .eq("id", workspace.organisation!.id)
    .single()
  const canEdit = atLeast(workspace.role, "admin")

  return (
    <div className="flex flex-col gap-6">
      <PageHeader title="Settings" description="How Starko works for your club." />
      <Section title="Club" description={canEdit ? undefined : "Only owners and admins can change these."}>
        <ActionForm action={saveClubSettings}>
          <fieldset disabled={!canEdit} className="contents">
            <div className="flex flex-col gap-2 sm:flex-row">
              <Field label="Club name">
                <input name="name" required defaultValue={org?.name ?? ""} className={inputClass} />
              </Field>
              <Field label="Sport" hint="Sets the words Starko uses: kick-off or face-off, pitch or rink, matchday or game day">
                <select name="sport" defaultValue={org?.sport ?? "football"} className={selectClass}>
                  {Object.entries(SPORTS).map(([k, s]) => (
                    <option key={k} value={k}>
                      {s.label}
                    </option>
                  ))}
                </select>
              </Field>
            </div>
            <div className="flex flex-col gap-2 sm:flex-row">
              <Field label="Currency" hint={`Contract values and the pipeline are shown like ${formatMoney(25000, org?.currency ?? "GBP")}`}>
                <select name="currency" defaultValue={org?.currency ?? "GBP"} className={selectClass}>
                  {CURRENCIES.map((c) => (
                    <option key={c} value={c}>
                      {CURRENCY_LABELS[c]}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="Time zone" hint="Start times, deadlines and emails use it">
                <select name="timezone" defaultValue={org?.timezone ?? "Europe/London"} className={selectClass}>
                  {TIMEZONES.map(([z, label]) => (
                    <option key={z} value={z}>
                      {label}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="Guest names close (hours before the start)" hint="After this, partners can't change guest names in their hub. Your team still can.">
                <input name="guest_cutoff_hours" type="number" min={0} max={336} defaultValue={org?.guest_cutoff_hours ?? 48} className={inputClass} />
              </Field>
            </div>
            <div className="flex flex-col gap-3 border-t pt-4">
              <p className="text-sm font-medium">Outside services</p>
              <label className="flex items-start gap-2 text-sm">
                <input type="checkbox" name="ai_enabled" defaultChecked={org?.ai_enabled !== false} className="mt-0.5" />
                <span>
                  Use AI for the inbox, proposal drafts and news summaries
                  <span className="block text-xs text-muted-foreground">
                    Sends the email text, partner names and package details involved to Anthropic. When off, Starko uses simple built-in rules instead.
                  </span>
                </span>
              </label>
              <label className="flex items-start gap-2 text-sm">
                <input type="checkbox" name="news_enabled" defaultChecked={org?.news_enabled !== false} className="mt-0.5" />
                <span>
                  Check the news for partners and prospects every day
                  <span className="block text-xs text-muted-foreground">Searches Google News for the company names you choose to watch.</span>
                </span>
              </label>
            </div>
          </fieldset>
        </ActionForm>
      </Section>
    </div>
  )
}
