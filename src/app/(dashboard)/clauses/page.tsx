import type { Metadata } from "next"

import { ActionForm, Field } from "@/components/action-form"
import { Empty, inputClass, PageHeader, Section, selectClass, textareaClass } from "@/components/page-header"
import { getClauses, TOPICS, type Clause } from "@/lib/clauses"
import { fmtDate } from "@/lib/format"
import { createAdminClient } from "@/lib/supabase/admin"
import { atLeast, getWorkspace } from "@/lib/workspace"

import { createClause, deleteClause, updateClause } from "./actions"

export const metadata: Metadata = { title: "Clause library" }

function ClauseFields({ c }: { c?: Clause }) {
  return (
    <>
      <div className="flex flex-col gap-2 sm:flex-row">
        <Field label="Title">
          <input name="title" required defaultValue={c?.title} placeholder="e.g. Payment terms" className={inputClass} />
        </Field>
        <Field label="Topic">
          <select name="topic" defaultValue={c?.topic ?? "general"} className={selectClass}>
            {Object.entries(TOPICS).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </select>
        </Field>
      </div>
      <Field label="Wording" hint="Use {partner}, {club}, {start}, {end} and {fee}: they're filled in from each contract.">
        <textarea name="body" required rows={6} defaultValue={c?.body} className={textareaClass} />
      </Field>
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" name="include_by_default" defaultChecked={c?.include_by_default ?? true} />
        Add to every new contract
      </label>
    </>
  )
}

export default async function ClausesPage() {
  const workspace = await getWorkspace()
  const org = workspace.organisation!.id
  const canManage = atLeast(workspace.role, "admin")
  const [clauses, { data: uses }] = await Promise.all([
    getClauses(org),
    createAdminClient().from("contract_clauses").select("clause_id").eq("organisation_id", org).not("clause_id", "is", null),
  ])
  const used = new Map<string, number>()
  for (const u of uses ?? []) used.set(u.clause_id!, (used.get(u.clause_id!) ?? 0) + 1)
  const byTopic = Object.keys(TOPICS)
    .map((t) => [t, clauses.filter((c) => c.topic === t)] as const)
    .filter(([, list]) => list.length)

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Clause library"
        description="Your club's approved contract wording. Every contract starts from these, so the same clause reads the same way for every partner, and you can see when a contract has changed it."
      />

      {!canManage && (
        <p className="rounded-lg border bg-muted/40 px-4 py-3 text-sm text-muted-foreground">
          Only admins and owners can change the library. You can still add these clauses to contracts and adjust a contract&apos;s copy.
        </p>
      )}

      {byTopic.length ? (
        byTopic.map(([topic, list]) => (
          <Section key={topic} title={TOPICS[topic as keyof typeof TOPICS]} flush>
            <ul className="divide-y">
              {list.map((c) => (
                <li key={c.id}>
                  <details>
                    <summary className="flex cursor-pointer items-start justify-between gap-3 px-4 py-3 text-sm hover:bg-muted/50">
                      <span className="min-w-0">
                        <span className="font-medium">{c.title}</span>
                        <span className="mt-0.5 line-clamp-2 block text-muted-foreground">{c.body}</span>
                      </span>
                      <span className="shrink-0 text-right text-xs text-muted-foreground">
                        {c.include_by_default ? "In every new contract" : "Add when needed"}
                        <span className="block">
                          {used.get(c.id) ? `In ${used.get(c.id)} ${used.get(c.id) === 1 ? "contract" : "contracts"}` : "Not used yet"}
                        </span>
                      </span>
                    </summary>
                    <div className="flex flex-col gap-3 border-t bg-muted/20 px-4 py-4">
                      {canManage ? (
                        <>
                          <ActionForm action={updateClause.bind(null, c.id)}>
                            <ClauseFields c={c} />
                          </ActionForm>
                          <p className="text-xs text-muted-foreground">
                            Last changed {fmtDate(c.updated_at)}
                            {c.updated_by ? ` by ${c.updated_by}` : ""}. Changing the wording here doesn&apos;t change contracts that already use it.
                          </p>
                          <ActionForm action={deleteClause.bind(null, c.id)} submitLabel="Remove from library" variant="outline">
                            <label className="flex items-center gap-2 text-sm">
                              <input type="checkbox" name="confirm" /> Remove it. Contracts keep their copy.
                            </label>
                          </ActionForm>
                        </>
                      ) : (
                        <p className="whitespace-pre-line text-sm">{c.body}</p>
                      )}
                    </div>
                  </details>
                </li>
              ))}
            </ul>
          </Section>
        ))
      ) : (
        <Section title="Clauses">
          <Empty>No clauses yet. Add your standard wording below, starting with the clauses every contract needs.</Empty>
        </Section>
      )}

      {canManage && (
        <Section title="Add a clause" description="Have your lawyer approve the wording before you use it.">
          <ActionForm action={createClause} submitLabel="Add to library" resetOnSuccess>
            <ClauseFields />
          </ActionForm>
        </Section>
      )}
    </div>
  )
}
