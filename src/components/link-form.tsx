"use client"

import { useActionState, useEffect, useRef } from "react"
import { CheckCircle2, CircleAlert, Link2, Loader2 } from "lucide-react"

import { Button } from "@/components/ui/button"

export type LinkFormState = { ok: boolean; message: string } | null

const inputClass =
  "h-8 w-full rounded-lg border border-input bg-transparent px-2.5 text-sm outline-none placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50"

const KINDS = [
  ["artwork", "Artwork"],
  ["logo", "Logo"],
  ["video", "Video"],
  ["social", "Social"],
  ["guidelines", "Brand guidelines"],
  ["copy", "Copy"],
  ["other", "Other"],
]

// Adds a SharePoint, OneDrive, Google Drive or Dropbox link instead of uploading the file.
export function LinkForm({
  action,
  askDetails,
  buttonLabel = "Add link",
}: {
  action: (prev: LinkFormState, formData: FormData) => Promise<LinkFormState>
  askDetails?: boolean
  buttonLabel?: string
}) {
  const [state, formAction, pending] = useActionState(action, null)
  const formRef = useRef<HTMLFormElement>(null)

  useEffect(() => {
    if (state?.ok) formRef.current?.reset()
  }, [state])

  return (
    <form ref={formRef} action={formAction} className="flex flex-col gap-2">
      <input
        name="url"
        type="url"
        required
        inputMode="url"
        placeholder="https://yourclub.sharepoint.com/..."
        className={inputClass}
        disabled={pending}
      />
      {askDetails && (
        <div className="flex flex-col gap-2 sm:flex-row">
          <input name="title" required placeholder="Name, e.g. Christmas LED loop" className={inputClass} disabled={pending} />
          <select name="kind" defaultValue="artwork" className={`${inputClass} sm:max-w-44`} disabled={pending}>
            {KINDS.map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </div>
      )}
      <input name="note" placeholder="Optional note" className={inputClass} disabled={pending} />
      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" size="sm" variant="outline" disabled={pending}>
          {pending ? <Loader2 className="animate-spin" /> : <Link2 />}
          {buttonLabel}
        </Button>
        {state && (
          <p className={`flex items-center gap-1.5 text-sm ${state.ok ? "text-emerald-700" : "text-destructive"}`}>
            {state.ok ? <CheckCircle2 className="size-4 shrink-0" /> : <CircleAlert className="size-4 shrink-0" />}
            {state.message}
          </p>
        )}
      </div>
      <p className="text-xs text-muted-foreground">
        The file stays where it is and uses no Starko storage. Make sure the link is shared with the people who need it.
      </p>
    </form>
  )
}
