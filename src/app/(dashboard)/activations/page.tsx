import type { Metadata } from "next"
import Link from "next/link"
import { AlertTriangle, ChevronRight } from "lucide-react"

import { Empty, PageHeader, Section, Stat, inputClass, selectClass } from "@/components/page-header"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { getActivations, getPlaybooks } from "@/lib/activations"
import { addDays, fmtDay, plural, relativeDue, todayIso } from "@/lib/format"
import { createAdminClient } from "@/lib/supabase/admin"
import { getWorkspace } from "@/lib/workspace"
import { createActivation } from "./actions"
import { requestTz } from "@/lib/tz"

export const metadata: Metadata = { title: "Activations" }

const STATUS = {
  planned: { label: "Planned", className: "" },
  in_progress: { label: "In progress", className: "border-sky-200 bg-sky-50 text-sky-800" },
  done: { label: "Done", className: "border-emerald-200 bg-emerald-50 text-emerald-800" },
  cancelled: { label: "Cancelled", className: "text-muted-foreground" },
} as const

export default async function ActivationsPage({ searchParams }: PageProps<"/activations">) {
  const sp = await searchParams
  const workspace = await getWorkspace()
  const org = workspace.organisation!.id
  const today = todayIso()
  const supabase = createAdminClient()

  const [activations, playbooks, partnersRes, fixturesRes] = await Promise.all([
    getActivations(org, today),
    getPlaybooks(org),
    supabase.from("partners").select("id, name").eq("organisation_id", org).order("name"),
    supabase
      .from("fixtures")
      .select("id, opponent, kickoff")
      .eq("organisation_id", org)
      .gte("kickoff", new Date().toISOString())
      .order("kickoff")
      .limit(10),
  ])
  const partners = partnersRes.data ?? []
  const fixtures = fixturesRes.data ?? []
  const preselect = typeof sp.partner === "string" ? sp.partner : ""

  const current = activations.filter((a) => a.status === "planned" || a.status === "in_progress")
  const past = activations.filter((a) => a.status === "done" || a.status === "cancelled")
  const overdue = current.reduce((n, a) => n + a.overdue, 0)
  const thisWeek = current.filter((a) => a.activation_date <= addDays(today, 7)).length

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Activations"
        description="A plan of action for every activation: who does what, by when, and what proof comes back. Partner steps appear in their hub."
      />

      <div className="grid gap-3 sm:grid-cols-3">
        <Stat label="Live plans" value={current.length} detail={`${thisWeek} happening in the next 7 days`} />
        <Stat label="Overdue steps" value={overdue} detail={overdue ? "Across live plans" : "Nothing late"} />
        <Stat label="Playbooks" value={playbooks.length} detail="Reusable checklists" />
      </div>

      <div className="grid gap-6 lg:grid-cols-[1fr_340px]">
        <Section title="Live plans" flush>
          {current.length === 0 && <Empty>No activations planned. Start one from a playbook.</Empty>}
          <ul className="divide-y">
            {current.map((a) => {
              const pct = a.total ? Math.round((a.done / a.total) * 100) : 0
              return (
                <li key={a.id}>
                  <Link href={`/activations/${a.id}`} className="flex items-center gap-4 px-4 py-3 hover:bg-muted/50">
                    <div className="w-14 shrink-0 text-center">
                      <p className="text-xs uppercase text-muted-foreground">
                        {new Date(a.activation_date).toLocaleDateString("en-GB", { month: "short", timeZone: requestTz() })}
                      </p>
                      <p className="text-xl font-semibold tabular-nums">{new Date(a.activation_date).getUTCDate()}</p>
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <p className="truncate text-sm font-medium">{a.title}</p>
                        <Badge variant="outline" className={STATUS[a.status].className}>
                          {STATUS[a.status].label}
                        </Badge>
                      </div>
                      <p className="truncate text-xs text-muted-foreground">
                        {a.partner?.name}
                        {a.fixture ? ` · vs ${a.fixture.opponent}` : ""}
                        {a.playbook ? ` · ${a.playbook.name}` : ""} · {relativeDue(a.activation_date)}
                      </p>
                      {a.nextStep && (
                        <p className="mt-1 truncate text-xs">
                          Next: {a.nextStep.title}{" "}
                          <span className="text-muted-foreground">
                            · {a.nextStep.owner === "partner" ? "partner" : (a.nextStep.assignee ?? "club")} · due {fmtDay(a.nextStep.due_date)}
                          </span>
                        </p>
                      )}
                      <div className="mt-2 flex items-center gap-2">
                        <div className="h-1.5 w-40 overflow-hidden rounded-full bg-muted">
                          <div className="h-full rounded-full bg-primary" style={{ width: `${pct}%` }} />
                        </div>
                        <span className="text-xs tabular-nums text-muted-foreground">
                          {a.done}/{a.total}
                        </span>
                        {a.overdue > 0 && (
                          <span className="flex items-center gap-1 text-xs font-medium text-destructive">
                            <AlertTriangle className="size-3" /> {plural(a.overdue, "overdue step")}
                          </span>
                        )}
                      </div>
                    </div>
                    <ChevronRight className="size-4 text-muted-foreground" />
                  </Link>
                </li>
              )
            })}
          </ul>
          {past.length > 0 && (
            <details className="border-t">
              <summary className="cursor-pointer px-4 py-3 text-sm text-muted-foreground hover:text-foreground">
                Finished · {past.length}
              </summary>
              <ul className="divide-y border-t">
                {past.map((a) => (
                  <li key={a.id}>
                    <Link href={`/activations/${a.id}`} className="flex justify-between px-4 py-2 text-sm hover:bg-muted/50">
                      <span>{a.title}</span>
                      <span className="text-xs text-muted-foreground">{fmtDay(a.activation_date)}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            </details>
          )}
        </Section>

        <div className="flex flex-col gap-6">
          <Section title="Plan an activation" description="Pick a playbook and a match. Every step gets a date and an owner.">
            <form action={createActivation} className="flex flex-col gap-2">
              <select name="partnerId" required defaultValue={preselect} className={selectClass}>
                <option value="" disabled>
                  Partner
                </option>
                {partners.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
              <select name="playbookId" defaultValue={playbooks[0]?.id ?? ""} className={selectClass}>
                <option value="">Blank plan</option>
                {playbooks.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} ({p.playbook_steps.length} steps)
                  </option>
                ))}
              </select>
              <select name="fixtureId" defaultValue="" className={selectClass}>
                <option value="">Not tied to a match</option>
                {fixtures.map((f) => (
                  <option key={f.id} value={f.id}>
                    vs {f.opponent} · {fmtDay(f.kickoff)}
                  </option>
                ))}
              </select>
              <label className="text-xs text-muted-foreground">
                Date (leave empty to use the match date)
                <input type="date" name="date" className={`${inputClass} mt-1`} />
              </label>
              <input name="title" placeholder="Name (optional)" className={inputClass} />
              <Button type="submit">Create plan</Button>
            </form>
          </Section>

          <Section title="Playbooks" description="Steps are counted from the activation day (D-day)." flush>
            <ul className="divide-y">
              {playbooks.map((p) => (
                <li key={p.id}>
                  <details>
                    <summary className="cursor-pointer px-4 py-2.5 text-sm hover:bg-muted/50">
                      <span className="font-medium">{p.name}</span>
                      <span className="text-xs text-muted-foreground"> · {p.playbook_steps.length} steps</span>
                    </summary>
                    <div className="px-4 pb-3">
                      {p.description && <p className="mb-2 text-xs text-muted-foreground">{p.description}</p>}
                      <ol className="flex flex-col gap-1 text-xs">
                        {p.playbook_steps.map((s) => (
                          <li key={s.id} className="flex gap-2">
                            <span className="w-12 shrink-0 tabular-nums text-muted-foreground">
                              {s.offset_days === 0 ? "D-day" : s.offset_days < 0 ? `D${s.offset_days}` : `D+${s.offset_days}`}
                            </span>
                            <span className="flex-1">{s.title}</span>
                            {s.owner === "partner" && (
                              <Badge variant="outline" className="h-4 px-1.5 text-[10px]">
                                Partner
                              </Badge>
                            )}
                          </li>
                        ))}
                      </ol>
                    </div>
                  </details>
                </li>
              ))}
            </ul>
          </Section>
        </div>
      </div>
    </div>
  )
}
