"use client"

import { useOptimistic, useTransition } from "react"
import { Check, X } from "lucide-react"

// One guest on the matchday list. Check-in shows straight away and saves in the background,
// so the person on the door isn't waiting on the network.
export function GuestRow({
  name,
  detail,
  dietary,
  checkedIn,
  toggle,
  remove,
  canRemove = true,
}: {
  name: string
  detail?: string | null
  dietary?: string | null
  checkedIn: boolean
  toggle: (next: boolean) => Promise<void>
  remove: () => Promise<void>
  canRemove?: boolean
}) {
  type View = { checked: boolean; gone: boolean }
  const [view, update] = useOptimistic<View, Partial<View>>({ checked: checkedIn, gone: false }, (cur, next) => ({ ...cur, ...next }))
  const [, start] = useTransition()
  if (view.gone) return null
  return (
    <li className="flex items-center gap-3 px-4 py-2">
      <button
        type="button"
        aria-pressed={view.checked}
        aria-label={view.checked ? `Undo check-in for ${name}` : `Check in ${name}`}
        onClick={() =>
          start(async () => {
            update({ checked: !view.checked })
            await toggle(!view.checked)
          })
        }
        className={`flex size-6 shrink-0 items-center justify-center rounded-md border transition-colors ${view.checked ? "border-emerald-600 bg-emerald-600 text-white" : "border-input bg-background hover:border-emerald-600"}`}
      >
        {view.checked && <Check className="size-4" />}
      </button>
      <div className="min-w-0 flex-1">
        <p className={`truncate text-sm ${view.checked ? "text-muted-foreground" : "font-medium"}`}>{name}</p>
        {detail && <p className="truncate text-xs text-muted-foreground">{detail}</p>}
      </div>
      {dietary && <span className="shrink-0 rounded border border-amber-200 bg-amber-50 px-1.5 py-0.5 text-[11px] text-amber-800">{dietary}</span>}
      {canRemove && (
        <button
          type="button"
          aria-label={`Remove ${name}`}
          onClick={() =>
            start(async () => {
              update({ gone: true })
              await remove()
            })
          }
          className="rounded p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
        >
          <X className="size-3.5" />
        </button>
      )}
    </li>
  )
}
