"use client"

import { useActionState } from "react"
import { CheckCircle2, CircleAlert, Loader2 } from "lucide-react"

import { inputClass, selectClass } from "@/components/page-header"
import { Button } from "@/components/ui/button"
import type { HubFormState } from "./actions"

type Props = {
  action: (prev: HubFormState, formData: FormData) => Promise<HubFormState>
  allocations: { id: string; label: string; remaining: number }[]
  fixtures: { id: string; label: string }[]
  labels?: { nothingLeft: string; left: string; noMatch: string; howMany: string; note: string; send: string }
}

const DEFAULT_LABELS = { nothingLeft: "Nothing left to request this season.", left: "{n} left", noMatch: "No specific match", howMany: "How many", note: "Optional note, e.g. names or who it's for", send: "Send request" }

export function RequestForm({ action, allocations, fixtures, labels = DEFAULT_LABELS }: Props) {
  const [state, formAction, pending] = useActionState(action, null)
  const open = allocations.filter((a) => a.remaining > 0)

  if (!open.length) return <p className="text-sm text-muted-foreground">{labels.nothingLeft}</p>

  return (
    <form action={formAction} className="flex flex-col gap-2">
      <div className="grid gap-2 sm:grid-cols-[1fr_1fr_90px]">
        <select name="allocationId" required className={selectClass} defaultValue={open[0].id}>
          {open.map((a) => (
            <option key={a.id} value={a.id}>
              {a.label} ({labels.left.replace("{n}", String(a.remaining))})
            </option>
          ))}
        </select>
        <select name="fixtureId" className={selectClass} defaultValue={fixtures[0]?.id ?? ""}>
          <option value="">{labels.noMatch}</option>
          {fixtures.map((f) => (
            <option key={f.id} value={f.id}>
              {f.label}
            </option>
          ))}
        </select>
        <input name="quantity" type="number" min={1} required placeholder={labels.howMany} className={inputClass} />
      </div>
      <input name="note" placeholder={labels.note} className={inputClass} />
      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" size="sm" disabled={pending}>
          {pending && <Loader2 className="animate-spin" />}
          {labels.send}
        </Button>
        {state && (
          <p className={`flex items-center gap-1.5 text-sm ${state.ok ? "text-emerald-700" : "text-destructive"}`}>
            {state.ok ? <CheckCircle2 className="size-4" /> : <CircleAlert className="size-4" />}
            {state.message}
          </p>
        )}
      </div>
    </form>
  )
}
