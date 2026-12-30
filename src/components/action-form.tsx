"use client"

import { startTransition, useActionState, useEffect, useRef } from "react"
import { CheckCircle2, CircleAlert, Loader2 } from "lucide-react"

import { Button } from "@/components/ui/button"

export type FormState = { ok: boolean; message: string } | null

// A form for a server action that reports back: shows a spinner while saving and the result after.
export function ActionForm({
  action,
  children,
  submitLabel = "Save",
  resetOnSuccess = false,
  className = "flex flex-col gap-2",
  variant = "default",
}: {
  action: (prev: FormState, formData: FormData) => Promise<FormState>
  children: React.ReactNode
  submitLabel?: string
  resetOnSuccess?: boolean
  className?: string
  variant?: "default" | "outline"
}) {
  const [state, formAction, pending] = useActionState(action, null)
  const ref = useRef<HTMLFormElement>(null)

  useEffect(() => {
    if (state?.ok && resetOnSuccess) ref.current?.reset()
  }, [state, resetOnSuccess])

  return (
    <form
      ref={ref}
      className={className}
      // Submitting by hand stops React clearing the form, so a mistake doesn't wipe what was typed.
      onSubmit={(e) => {
        e.preventDefault()
        const submitter = (e.nativeEvent as SubmitEvent).submitter as HTMLElement | null
        const fd = new FormData(e.currentTarget, submitter)
        startTransition(() => formAction(fd))
      }}
    >
      <fieldset disabled={pending} className="contents">
        {children}
      </fieldset>
      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" size="sm" variant={variant} disabled={pending}>
          {pending && <Loader2 className="animate-spin" />}
          {submitLabel}
        </Button>
        {state && (
          <p className={`flex items-center gap-1.5 text-sm ${state.ok ? "text-emerald-700" : "text-destructive"}`}>
            {state.ok ? <CheckCircle2 className="size-4 shrink-0" /> : <CircleAlert className="size-4 shrink-0" />}
            {state.message}
          </p>
        )}
      </div>
    </form>
  )
}

export function Field({ label, children, hint }: { label: string; children: React.ReactNode; hint?: string }) {
  return (
    <label className="flex min-w-0 flex-1 flex-col gap-1 text-xs font-medium text-muted-foreground">
      {label}
      {children}
      {hint && <span className="font-normal">{hint}</span>}
    </label>
  )
}
