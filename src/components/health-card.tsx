import { CircleAlert, CircleCheck } from "lucide-react"

import { BAND_LABELS, BAND_STYLE, type Health } from "@/lib/health"

export function HealthBadge({ h, showScore = true }: { h: Health; showScore?: boolean }) {
  return (
    <span className={`inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-[11px] font-medium ${BAND_STYLE[h.band]}`}>
      {BAND_LABELS[h.band]}
      {showScore && h.band !== "new" && <span className="tabular-nums opacity-70">{h.score}</span>}
    </span>
  )
}

export function HealthCard({ h, title = "Partner health" }: { h: Health; title?: string }) {
  return (
    <section className="rounded-xl border bg-card">
      <div className="flex items-center justify-between gap-2 px-4 py-3">
        <div>
          <h2 className="text-sm font-semibold">{title}</h2>
          <p className="text-xs text-muted-foreground">From delivery, proof, ticket use, hub activity, news and renewal timing.</p>
        </div>
        <HealthBadge h={h} />
      </div>
      <ul className="flex flex-col gap-1.5 border-t px-4 py-3">
        {h.reasons.length ? (
          h.reasons.slice(0, 6).map((r) => (
            <li key={r.text} className="flex items-start gap-2 text-sm">
              {r.tone === "bad" ? (
                <CircleAlert className="mt-0.5 size-4 shrink-0 text-amber-600" />
              ) : (
                <CircleCheck className="mt-0.5 size-4 shrink-0 text-emerald-600" />
              )}
              {r.text}
            </li>
          ))
        ) : (
          <li className="text-sm text-muted-foreground">Not enough history yet. This fills in as deliverables come due.</li>
        )}
      </ul>
    </section>
  )
}
