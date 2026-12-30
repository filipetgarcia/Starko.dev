import type { Metadata } from "next"
import Link from "next/link"
import { notFound } from "next/navigation"
import { ArrowLeft, Camera, CheckCircle2, Circle } from "lucide-react"

import { PageHeader, Section, inputClass, selectClass } from "@/components/page-header"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { getActivation } from "@/lib/activations"
import { daysBetween, fmtDate, fmtDay, relativeDue, todayIso } from "@/lib/format"
import { getWorkspace } from "@/lib/workspace"
import { addStep, saveAsPlaybook, setActivationStatus, toggleStep, updateStep } from "../actions"

export const metadata: Metadata = { title: "Activation plan" }

function phase(dueDate: string, activationDate: string) {
  const d = daysBetween(activationDate, dueDate)
  if (d < -7) return "Preparation"
  if (d < 0) return "Final week"
  if (d === 0) return "On the day"
  return "Follow-up"
}

export default async function ActivationPage({ params }: PageProps<"/activations/[id]">) {
  const { id } = await params
  const workspace = await getWorkspace()
  const activation = await getActivation(workspace.organisation!.id, id)
  if (!activation) notFound()

  const today = todayIso()
  const done = activation.steps.filter((s) => s.done_at).length
  const total = activation.steps.length
  const overdue = activation.steps.filter((s) => !s.done_at && s.due_date < today).length
  const partnerOpen = activation.steps.filter((s) => s.owner === "partner" && !s.done_at).length
  const phases = ["Preparation", "Final week", "On the day", "Follow-up"]
    .map((name) => ({ name, steps: activation.steps.filter((s) => phase(s.due_date, activation.activation_date) === name) }))
    .filter((p) => p.steps.length)

  return (
    <div className="flex flex-col gap-6">
      <Link href="/activations" className="flex w-fit items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-4" /> Activations
      </Link>

      <PageHeader
        eyebrow={
          <>
            {activation.partners && (
              <Link href={`/partners/${activation.partners.id}`} className="hover:underline">
                {activation.partners.name}
              </Link>
            )}
            {activation.fixtures ? ` · vs ${activation.fixtures.opponent}` : ""}
            {activation.playbooks ? ` · ${activation.playbooks.name}` : ""}
          </>
        }
        title={activation.title}
        description={`${fmtDay(activation.activation_date)} (${relativeDue(activation.activation_date)}) · owner ${activation.owner_name ?? "unassigned"}`}
        actions={
          <form action={setActivationStatus} className="flex items-center gap-2">
            <input type="hidden" name="activationId" value={activation.id} />
            <select key={activation.status} name="status" defaultValue={activation.status} className={selectClass}>
              <option value="planned">Planned</option>
              <option value="in_progress">In progress</option>
              <option value="done">Done</option>
              <option value="cancelled">Cancelled</option>
            </select>
            <Button type="submit" variant="outline" size="sm" className="h-8">
              Update
            </Button>
          </form>
        }
      />

      <div className="rounded-xl border bg-card px-4 py-4">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <p className="text-sm">
            <span className="text-2xl font-semibold tabular-nums">{done}</span>
            <span className="text-muted-foreground"> of {total} steps done</span>
          </p>
          <p className="text-xs text-muted-foreground">
            {overdue > 0 && <span className="font-medium text-destructive">{overdue} overdue · </span>}
            {partnerOpen} waiting on {activation.partners?.contact_name ?? "the partner"} (shown in their hub)
          </p>
        </div>
        <div className="mt-3 h-2 overflow-hidden rounded-full bg-muted">
          <div className="h-full rounded-full bg-primary" style={{ width: `${total ? (done / total) * 100 : 0}%` }} />
        </div>
      </div>

      {phases.map((p) => (
        <Section key={p.name} title={p.name} flush>
          <ul className="divide-y">
            {p.steps.map((s) => {
              const late = !s.done_at && s.due_date < today
              return (
                <li key={s.id} className="flex flex-col gap-2 px-4 py-3 sm:flex-row sm:items-center">
                  <div className="flex min-w-0 flex-1 items-start gap-3">
                    <form action={toggleStep} className="pt-0.5">
                      <input type="hidden" name="stepId" value={s.id} />
                      <input type="hidden" name="done" value={s.done_at ? "0" : "1"} />
                      <button type="submit" aria-label={s.done_at ? "Mark as not done" : "Mark as done"} className="text-muted-foreground hover:text-foreground">
                        {s.done_at ? <CheckCircle2 className="size-5 text-emerald-600" /> : <Circle className="size-5" />}
                      </button>
                    </form>
                    <div className="min-w-0 flex-1">
                      <p className={`text-sm ${s.done_at ? "text-muted-foreground line-through" : ""}`}>{s.title}</p>
                      <p className="text-xs text-muted-foreground">
                        {s.done_at
                          ? `Done ${fmtDate(s.done_at)}${s.done_by ? ` by ${s.done_by}` : ""}`
                          : <span className={late ? "font-medium text-destructive" : ""}>Due {fmtDay(s.due_date)} · {relativeDue(s.due_date)}</span>}
                        {s.note ? ` · ${s.note}` : ""}
                      </p>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 pl-8 sm:pl-0">
                    {s.needs_proof && (
                      <Badge variant="outline" className="gap-1">
                        <Camera /> Proof
                      </Badge>
                    )}
                    {s.owner === "partner" ? (
                      <Badge variant="outline" className="border-violet-200 bg-violet-50 text-violet-800">
                        Partner
                      </Badge>
                    ) : (
                      <form action={updateStep} className="flex items-center gap-1">
                        <input type="hidden" name="stepId" value={s.id} />
                        <input name="assignee" defaultValue={s.assignee ?? ""} placeholder="Assign to" className={`${inputClass} h-7 w-32 text-xs`} />
                        <input type="date" name="due_date" defaultValue={s.due_date} className={`${inputClass} h-7 w-36 text-xs`} />
                        <Button type="submit" variant="ghost" size="xs">
                          Save
                        </Button>
                      </form>
                    )}
                  </div>
                </li>
              )
            })}
          </ul>
        </Section>
      ))}

      <div className="grid gap-6 lg:grid-cols-2">
        <Section title="Add a step">
          <form action={addStep} className="flex flex-col gap-2">
            <input type="hidden" name="activationId" value={activation.id} />
            <input name="title" required placeholder="e.g. Book photographer" className={inputClass} />
            <div className="flex gap-2">
              <input type="date" name="due_date" required defaultValue={activation.activation_date} className={inputClass} />
              <select name="owner" defaultValue="club" className={selectClass}>
                <option value="club">Club</option>
                <option value="partner">Partner</option>
              </select>
              <Button type="submit" variant="outline" size="sm" className="h-8">
                Add
              </Button>
            </div>
          </form>
        </Section>
        <Section title="Save as a playbook" description="Reuse this plan's steps and timings next time.">
          <form action={saveAsPlaybook} className="flex gap-2">
            <input type="hidden" name="activationId" value={activation.id} />
            <input name="name" required placeholder="Playbook name" className={inputClass} />
            <Button type="submit" variant="outline" size="sm" className="h-8">
              Save
            </Button>
          </form>
        </Section>
      </div>
    </div>
  )
}
