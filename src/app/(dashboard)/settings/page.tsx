import type { Metadata } from "next"

import { ActionForm, Field } from "@/components/action-form"
import { PageHeader, Section, inputClass, selectClass } from "@/components/page-header"
import { CURRENCIES, CURRENCY_LABELS, formatMoney } from "@/lib/money"
import { TIMEZONES } from "@/lib/tz"
import { createAdminClient } from "@/lib/supabase/admin"
import { atLeast, getWorkspace } from "@/lib/workspace"

import { saveClubSettings } from "./actions"

export const metadata: Metadata = { title: "Settings" }

export default async function SettingsPage() {
  const workspace = await getWorkspace()
  const { data: org } = await createAdminClient()
    .from("organisations")
    .select("name, currency, guest_cutoff_hours, timezone")
    .eq("id", workspace.organisation!.id)
    .single()
  const canEdit = atLeast(workspace.role, "admin")

  return (
    <div className="flex flex-col gap-6">
      <PageHeader title="Settings" description="How Starko works for your club." />
      <Section title="Club" description={canEdit ? undefined : "Only owners and admins can change these."}>
        <ActionForm action={saveClubSettings}>
          <fieldset disabled={!canEdit} className="contents">
            <Field label="Club name">
              <input name="name" required defaultValue={org?.name ?? ""} className={inputClass} />
            </Field>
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
              <Field label="Time zone" hint="Kick-off times, deadlines and emails use it">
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
          </fieldset>
        </ActionForm>
      </Section>
    </div>
  )
}
