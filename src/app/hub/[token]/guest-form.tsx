"use client"

import { startTransition, useActionState, useEffect, useRef } from "react"
import { CheckCircle2, CircleAlert, Loader2 } from "lucide-react"

import { textareaClass } from "@/components/page-header"
import { Button } from "@/components/ui/button"
import type { HubFormState } from "./actions"

export function GuestForm({
  action,
  left,
  labels,
}: {
  action: (prev: HubFormState, fd: FormData) => Promise<HubFormState>
  left: number
  labels?: { placeholder: string; add: string }
}) {
  const [state, formAction, pending] = useActionState(action, null)
  const ref = useRef<HTMLFormElement>(null)
  useEffect(() => {
    if (state?.ok) ref.current?.reset()
  }, [state])
  return (
    <form
      ref={ref}
      className="mt-2 flex flex-col gap-2"
      onSubmit={(e) => {
        e.preventDefault()
        const fd = new FormData(e.currentTarget)
        startTransition(() => formAction(fd))
      }}
    >
      <textarea
        name="names"
        rows={Math.min(4, left)}
        placeholder={labels?.placeholder ?? `${left} ${left === 1 ? "place" : "places"} left. One guest per line, e.g.\nJana Nováková, vegetarian`}
        className={textareaClass}
      />
      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" size="sm" disabled={pending}>
          {pending && <Loader2 className="animate-spin" />}
          {labels?.add ?? "Add guests"}
        </Button>
        {state && (
          <span className={`flex items-center gap-1 text-xs ${state.ok ? "text-emerald-700" : "text-red-700"}`}>
            {state.ok ? <CheckCircle2 className="size-3.5" /> : <CircleAlert className="size-3.5" />}
            {state.message}
          </span>
        )}
      </div>
    </form>
  )
}
