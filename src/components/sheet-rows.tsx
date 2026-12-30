"use client"

import { useOptimistic, useRef, useTransition } from "react"
import { Check, MoreHorizontal, X } from "lucide-react"

type State = "new" | "running" | "removing"

const STATE_STYLE: Record<State, string> = {
  new: "bg-yellow-100 dark:bg-yellow-500/20",
  removing: "bg-red-100 dark:bg-red-500/20",
  running: "",
}

function Box({ on, label, onClick }: { on: boolean; label: string; onClick: () => void }) {
  return (
    <button
      type="button"
      aria-label={label}
      aria-pressed={on}
      onClick={onClick}
      className={`mt-0.5 flex size-4 shrink-0 items-center justify-center rounded border transition-colors ${on ? "border-primary bg-primary text-primary-foreground" : "border-input bg-background hover:border-primary"}`}
    >
      {on && <Check className="size-3" />}
    </button>
  )
}

// A line on the matchday sheet. Ticks and state changes show straight away and save in the background.
export function SheetItemRow({
  title,
  note,
  state,
  checked,
  deliverable,
  toggle,
  setState,
  remove,
}: {
  title: string
  note: string | null
  state: State
  checked: boolean
  deliverable: string | null
  toggle: () => Promise<void>
  setState: (state: State) => Promise<void>
  remove: () => Promise<void>
}) {
  type View = { state: State; checked: boolean; gone: boolean }
  const [view, update] = useOptimistic<View, Partial<View>>({ state, checked, gone: false }, (cur, next) => ({ ...cur, ...next }))
  const [, start] = useTransition()
  const menu = useRef<HTMLDetailsElement>(null)
  const close = () => menu.current?.removeAttribute("open")

  if (view.gone) return null
  return (
    <li className="group flex items-start gap-2 py-1">
      <Box
        on={view.checked}
        label={view.checked ? `Mark ${title} as not checked` : `Mark ${title} as checked`}
        onClick={() =>
          start(async () => {
            update({ checked: !view.checked })
            await toggle()
          })
        }
      />
      <div className="min-w-0 flex-1">
        <span className={`rounded px-1 text-sm ${STATE_STYLE[view.state]} ${view.checked ? "text-muted-foreground line-through" : ""}`}>{title}</span>
        {note && <span className="ml-1 text-xs text-muted-foreground">{note}</span>}
        {view.state === "new" && <span className="ml-1 text-[11px] font-medium text-yellow-700">New</span>}
        {view.state === "removing" && <span className="ml-1 text-[11px] font-medium text-red-700">Coming off</span>}
        {deliverable && <span className="ml-1 text-[11px] text-muted-foreground">· {deliverable}</span>}
      </div>
      <details ref={menu} className="relative">
        <summary
          className="flex size-6 cursor-pointer list-none items-center justify-center rounded text-muted-foreground hover:bg-muted"
          aria-label={`Options for ${title}`}
        >
          <MoreHorizontal className="size-4" />
        </summary>
        <div className="absolute right-0 z-10 mt-1 flex w-44 flex-col rounded-lg border bg-popover p-1 text-sm shadow-md">
          {(["new", "running", "removing"] as const)
            .filter((s) => s !== view.state)
            .map((s) => (
              <button
                key={s}
                type="button"
                className="w-full rounded px-2 py-1.5 text-left hover:bg-muted"
                onClick={() => {
                  close()
                  start(async () => {
                    update({ state: s })
                    await setState(s)
                  })
                }}
              >
                {s === "new" ? "Mark as new" : s === "running" ? "Keep running" : "Coming off this match"}
              </button>
            ))}
          <button
            type="button"
            className="flex w-full items-center gap-1 rounded px-2 py-1.5 text-left text-destructive hover:bg-muted"
            onClick={() => {
              close()
              start(async () => {
                update({ gone: true })
                await remove()
              })
            }}
          >
            <X className="size-3.5" /> Delete line
          </button>
        </div>
      </details>
    </li>
  )
}

export function ChecklistRow({
  title,
  done,
  doneBy,
  hint,
  toggle,
}: {
  title: string
  done: boolean
  doneBy: string | null
  hint: string | null
  toggle: () => Promise<void>
}) {
  const [isDone, setDone] = useOptimistic(done)
  const [, start] = useTransition()
  return (
    <li className="flex items-center gap-3 px-4 py-2.5">
      <Box
        on={isDone}
        label={isDone ? `Mark "${title}" as not done` : `Mark "${title}" as done`}
        onClick={() =>
          start(async () => {
            setDone(!isDone)
            await toggle()
          })
        }
      />
      <span className={`flex-1 text-sm ${isDone ? "text-muted-foreground line-through" : ""}`}>{title}</span>
      {hint && !isDone && <span className="text-xs text-muted-foreground">{hint}</span>}
      {isDone && doneBy && <span className="text-xs text-muted-foreground">{doneBy}</span>}
    </li>
  )
}
