import type { Metadata } from "next"

import { terms } from "@/lib/sport"
import { ActionForm, Field } from "@/components/action-form"
import { Empty, inputClass, PageHeader, Section, selectClass } from "@/components/page-header"
import { PLACEMENT_LABELS } from "@/lib/contracts"
import { getSetup, SOURCE_KIND_LABELS, type Screen, type Source, type SourceKind } from "@/lib/matchday"
import { createAdminClient } from "@/lib/supabase/admin"
import { atLeast, getWorkspace } from "@/lib/workspace"

import {
  addTemplateItem,
  applyStandardSetup,
  deleteScreen,
  deleteSource,
  deleteTemplateItem,
  saveScreen,
  saveSource,
} from "./actions"

export const metadata: Metadata = { title: "Matchday setup" }

function ScreenFields({ s }: { s?: Screen }) {
  return (
    <div className="flex flex-col gap-2 sm:flex-row">
      <Field label="Screen">
        <input name="name" required defaultValue={s?.name} placeholder="e.g. LED" className={inputClass} />
      </Field>
      <Field label="Takes deliverables placed on" hint="Partner deliverables with this placement appear here">
        <select name="placement" defaultValue={s?.placement ?? "led"} className={selectClass}>
          {Object.entries(PLACEMENT_LABELS).map(([k, v]) => (
            <option key={k} value={k}>
              {v}
            </option>
          ))}
        </select>
      </Field>
      <Field label="Supplier">
        <input name="supplier_name" defaultValue={s?.supplier_name ?? ""} placeholder="Who runs it" className={inputClass} />
      </Field>
      <Field label="Supplier email">
        <input name="supplier_email" type="email" defaultValue={s?.supplier_email ?? ""} className={inputClass} />
      </Field>
    </div>
  )
}

function SourceFields({ s, partners }: { s?: Source; partners: { id: string; name: string }[] }) {
  return (
    <div className="flex flex-col gap-2 sm:flex-row">
      <Field label="Group">
        <input name="name" required defaultValue={s?.name} placeholder="e.g. the league, an agency" className={inputClass} />
      </Field>
      <Field label="Type">
        <select name="kind" defaultValue={s?.kind ?? "other"} className={selectClass}>
          {(Object.keys(SOURCE_KIND_LABELS) as SourceKind[]).map((k) => (
            <option key={k} value={k}>
              {SOURCE_KIND_LABELS[k]}
            </option>
          ))}
        </select>
      </Field>
      <Field label="Only for one partner" hint="Optional: their deliverables go under this group">
        <select name="partner_id" defaultValue={s?.partner_id ?? ""} className={selectClass}>
          <option value="">No</option>
          {partners.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </select>
      </Field>
    </div>
  )
}

export default async function MatchdaySetupPage() {
  const workspace = await getWorkspace()
  const org = workspace.organisation!.id
  const [{ screens, sources, template }, { data: partners }] = await Promise.all([
    getSetup(org),
    createAdminClient().from("partners").select("id, name").eq("organisation_id", org).order("name"),
  ])
  const canEdit = atLeast(workspace.role, "admin")
  const empty = !screens.length && !sources.length && !template.length

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={`${terms().matchday} setup`}
        description="The screens your club runs content on, the groups content comes from, and the checklist every match starts with. Each match's sheet is built from this."
      />

      {empty && canEdit && (
        <Section title="Start with the standard setup" description="Four screens, six content groups and a 15-step matchday checklist. Rename or remove anything afterwards.">
          <ActionForm action={applyStandardSetup} submitLabel="Use the standard setup" className="flex items-center gap-3">
            {null}
          </ActionForm>
        </Section>
      )}

      <Section title="Screens" description="Each one is a column on the matchday sheet, with its own content list for the supplier." flush>
        {screens.length ? (
          <ul className="divide-y">
            {screens.map((s) => (
              <li key={s.id}>
                <details>
                  <summary className="flex cursor-pointer items-center justify-between gap-2 px-4 py-3 text-sm hover:bg-muted/50">
                    <span className="font-medium">{s.name}</span>
                    <span className="text-muted-foreground">
                      {PLACEMENT_LABELS[s.placement ?? "other"]}
                      {s.supplier_name ? ` · ${s.supplier_name}` : ""}
                    </span>
                  </summary>
                  {canEdit && (
                    <div className="flex flex-col gap-3 border-t bg-muted/20 px-4 py-4">
                      <ActionForm action={saveScreen.bind(null, s.id)}>
                        <ScreenFields s={s} />
                      </ActionForm>
                      <ActionForm action={deleteScreen.bind(null, s.id)} submitLabel="Remove screen" variant="outline" className="flex items-center gap-2">
                        {null}
                      </ActionForm>
                    </div>
                  )}
                </details>
              </li>
            ))}
          </ul>
        ) : (
          <Empty>No screens yet.</Empty>
        )}
        {canEdit && (
          <div className="border-t px-4 py-4">
            <ActionForm action={saveScreen.bind(null, null)} submitLabel="Add screen" resetOnSuccess>
              <ScreenFields />
            </ActionForm>
          </div>
        )}
      </Section>

      <Section title="Content groups" description="Who content comes from. Lines on the sheet are grouped under these, in this order." flush>
        {sources.length ? (
          <ul className="divide-y">
            {sources.map((s) => (
              <li key={s.id}>
                <details>
                  <summary className="flex cursor-pointer items-center justify-between gap-2 px-4 py-3 text-sm hover:bg-muted/50">
                    <span className="font-medium">{s.name}</span>
                    <span className="text-muted-foreground">
                      {SOURCE_KIND_LABELS[s.kind]}
                      {s.partner_id ? ` · ${partners?.find((p) => p.id === s.partner_id)?.name ?? ""}` : ""}
                    </span>
                  </summary>
                  {canEdit && (
                    <div className="flex flex-col gap-3 border-t bg-muted/20 px-4 py-4">
                      <ActionForm action={saveSource.bind(null, s.id)}>
                        <SourceFields s={s} partners={partners ?? []} />
                      </ActionForm>
                      <ActionForm action={deleteSource.bind(null, s.id)} submitLabel="Remove group" variant="outline" className="flex items-center gap-2">
                        {null}
                      </ActionForm>
                    </div>
                  )}
                </details>
              </li>
            ))}
          </ul>
        ) : (
          <Empty>No groups yet.</Empty>
        )}
        {canEdit && (
          <div className="border-t px-4 py-4">
            <ActionForm action={saveSource.bind(null, null)} submitLabel="Add group" resetOnSuccess>
              <SourceFields partners={partners ?? []} />
            </ActionForm>
          </div>
        )}
      </Section>

      <Section title={`${terms().matchday} checklist`} description="Copied onto every new matchday sheet. Changes here don't affect sheets already started." flush>
        {template.length ? (
          <ol className="divide-y">
            {template.map((t, i) => (
              <li key={t.id} className="flex items-center justify-between gap-3 px-4 py-2.5 text-sm">
                <span>
                  <span className="mr-2 text-muted-foreground tabular-nums">{i + 1}.</span>
                  {t.title}
                  {t.screen_id && (
                    <span className="ml-1 text-xs text-muted-foreground">· {screens.find((s) => s.id === t.screen_id)?.name} supplier step</span>
                  )}
                </span>
                {canEdit && (
                  <ActionForm action={deleteTemplateItem.bind(null, t.id)} submitLabel="Remove" variant="outline" className="flex items-center gap-2">
                    {null}
                  </ActionForm>
                )}
              </li>
            ))}
          </ol>
        ) : (
          <Empty>No checklist yet.</Empty>
        )}
        {canEdit && (
          <div className="border-t px-4 py-4">
            <ActionForm action={addTemplateItem} submitLabel="Add task" resetOnSuccess>
              <div className="flex flex-col gap-2 sm:flex-row">
                <Field label="Task">
                  <input name="title" required placeholder="e.g. Exterior screen content sent" className={inputClass} />
                </Field>
                <Field label="Supplier step for">
                  <select name="screen_id" defaultValue="" className={selectClass}>
                    <option value="">No screen</option>
                    {screens.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name}
                      </option>
                    ))}
                  </select>
                </Field>
              </div>
            </ActionForm>
          </div>
        )}
      </Section>
    </div>
  )
}
