"use client"

import { useState } from "react"

type Item = { what: string; partner: string; before: string; after: string }

const ITEMS: Item[] = [
  { what: "LED rotation, 2 × 30 seconds", partner: "Harbour Bank", before: "Sat 16 Jan", after: "Sun 17 Jan" },
  { what: "Guest names for the executive box", partner: "Kestrel Motors", before: "Thu 14 Jan, 15:00", after: "Fri 15 Jan, 12:30" },
  { what: "Matchday social post", partner: "Northline Energy", before: "Sat 16 Jan", after: "Sun 17 Jan" },
  { what: "Car display on the concourse", partner: "Kestrel Motors", before: "Sat 16 Jan", after: "Sun 17 Jan" },
]

const changed =
  "rounded px-1 -mx-1 transition-colors duration-500 motion-reduce:transition-none"

export function FixtureDemo() {
  const [moved, setMoved] = useState(false)
  const hl = moved ? "bg-[var(--amber)] text-[var(--amber-ink)]" : "bg-transparent"

  return (
    <div className="rounded-xl border border-[var(--line)] bg-white shadow-[0_1px_0_var(--line)]">
      <div className="flex flex-wrap items-end justify-between gap-3 border-b border-[var(--line)] px-5 py-4">
        <div>
          <p className="text-sm text-[var(--ink-soft)]">Riverside FC vs Holloway Town</p>
          <p className="mt-0.5 text-2xl font-extrabold [font-stretch:75%]">
            <span className={`${changed} ${hl}`}>{moved ? "Sun 17 Jan, 12:30" : "Sat 16 Jan, 15:00"}</span>
          </p>
          <p className={`mt-1 text-sm text-[var(--amber-ink)] ${moved ? "visible" : "invisible"}`}>Moved from Sat 16 Jan, 15:00</p>
        </div>
        <button
          type="button"
          onClick={() => setMoved((m) => !m)}
          aria-pressed={moved}
          className="rounded-lg bg-[var(--teal)] px-3.5 py-2 text-sm font-semibold text-white hover:bg-[var(--teal-dark)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--teal)]"
        >
          {moved ? "Move it back" : "Move to Sunday 12:30"}
        </button>
      </div>

      <ul className="divide-y divide-[var(--line)]">
        {ITEMS.map((i) => (
          <li key={i.what} className="flex items-baseline justify-between gap-4 px-5 py-3 text-sm">
            <div className="min-w-0">
              <p className="font-medium">{i.what}</p>
              <p className="text-[var(--ink-soft)]">{i.partner}</p>
            </div>
            <p className="shrink-0 text-right tabular-nums text-[var(--ink-soft)]">
              due <span className={`${changed} ${hl}`}>{moved ? i.after : i.before}</span>
            </p>
          </li>
        ))}
      </ul>

      <p aria-live="polite" className="border-t border-[var(--line)] px-5 py-3 text-sm text-[var(--ink-soft)]">
        {moved
          ? "Every date moved with the match. Harbour Bank, Kestrel Motors, Northline Energy and the ticket office have been sent the new time."
          : "The league has moved your match for TV. Press the button to see what happens."}
      </p>
    </div>
  )
}
