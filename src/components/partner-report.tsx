import { CheckCircle2, CircleAlert, Clock, MessageSquareWarning } from "lucide-react"

import { PrintButton } from "@/components/print-button"
import { fmtDate, fmtDateTime, fmtDay } from "@/lib/format"
import { formatMoney } from "@/lib/money"
import { PERIOD_OPTIONS, type PartnerReport } from "@/lib/reports"

const fmtLong = (iso: string) =>
  new Date(`${iso}T12:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" })

const PLACEMENT: Record<string, string> = {
  led: "LED boards",
  in_bowl: "In-bowl screen",
  concourse: "Concourse screens",
  boards: "Boards",
  surface: "Ice / pitch logos",
  kit: "Kit",
  naming: "Naming rights",
  broadcast: "Broadcast",
  social: "Social",
  hospitality: "Hospitality",
  print: "Print",
  other: "Other",
}

function Figure({ label, value, detail }: { label: string; value: React.ReactNode; detail?: React.ReactNode }) {
  return (
    <div className="break-inside-avoid border-l-2 border-primary/30 pl-3">
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className="text-2xl font-semibold tabular-nums">{value}</p>
      {detail && <p className="text-xs text-muted-foreground">{detail}</p>}
    </div>
  )
}

function Status({ status, due, today }: { status: string; due: string; today: string }) {
  if (status === "delivered")
    return (
      <span className="inline-flex items-center gap-1 text-emerald-700">
        <CheckCircle2 className="size-3.5" /> Delivered
      </span>
    )
  if (due < today)
    return (
      <span className="inline-flex items-center gap-1 text-destructive">
        <CircleAlert className="size-3.5" /> Overdue
      </span>
    )
  return (
    <span className="inline-flex items-center gap-1 text-muted-foreground">
      <Clock className="size-3.5" /> Due {fmtDate(due)}
    </span>
  )
}

// The report itself. Used by the club (with all proof) and in the partner's hub (shared proof only).
export function PartnerReportView({ report, basePath }: { report: NonNullable<PartnerReport>; basePath: string }) {
  const t = report.totals
  const isClub = report.audience === "club"
  const images = report.groups
    .flatMap((g) => g.items.flatMap((d) => d.proof.map((p) => ({ ...p, deliverable: d.title, match: g.label }))))
    .filter((p) => p.url && p.mime_type?.startsWith("image/"))
    .slice(0, 12)

  return (
    <article className="mx-auto max-w-4xl bg-background px-6 py-8 print:max-w-none print:px-0 print:py-0">
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3 print:hidden">
        <nav className="flex flex-wrap gap-1 text-sm">
          {PERIOD_OPTIONS.map(([key, label]) => (
            <a
              key={key}
              href={`${basePath}?period=${key}`}
              className={`rounded-md px-2.5 py-1 ${report.period.key === key ? "bg-primary/10 font-medium text-primary" : "text-muted-foreground hover:bg-muted"}`}
            >
              {label}
            </a>
          ))}
          <form action={basePath} className="flex items-center gap-1">
            <input type="hidden" name="period" value="custom" />
            <input type="date" name="from" defaultValue={report.period.from} aria-label="From" className="rounded-md border px-2 py-0.5 text-sm" />
            <span className="text-muted-foreground">to</span>
            <input type="date" name="to" defaultValue={report.period.to} aria-label="To" className="rounded-md border px-2 py-0.5 text-sm" />
            <button type="submit" className="rounded-md px-2 py-1 text-muted-foreground hover:bg-muted">
              Go
            </button>
          </form>
        </nav>
        <PrintButton />
      </div>

      <header className="border-b pb-6">
        <p className="text-sm text-muted-foreground">
          {report.organisation} × {report.partner.name}
        </p>
        <h1 className="mt-1 text-3xl font-semibold tracking-tight">Partnership delivery report</h1>
        <p className="mt-2 text-sm text-muted-foreground">
          {report.period.label}: {fmtLong(report.period.from)} to {fmtLong(report.period.to)}
          {report.partner.tier && ` · ${report.partner.tier}`}
          {report.partner.contract_end && ` · contract to ${fmtDate(report.partner.contract_end)}`}
        </p>
      </header>

      <section className="grid grid-cols-2 gap-6 border-b py-6 sm:grid-cols-4">
        <Figure
          label="Delivered"
          value={`${t.delivered} of ${t.deliverables}`}
          detail={
            t.deliverables === t.delivered
              ? "Everything delivered"
              : [t.overdue && `${t.overdue} overdue`, t.upcoming && `${t.upcoming} still to come`].filter(Boolean).join(", ")
          }
        />
        <Figure
          label="On time so far"
          value={t.deliveredOnDue === null ? "–" : `${t.deliveredOnDue}%`}
          detail={t.overdue ? `${t.overdue} overdue` : "Nothing overdue"}
        />
        <Figure label="With proof" value={`${t.withProof} of ${t.delivered}`} detail={`${t.proofItems} proof items`} />
        <Figure
          label="Signed off by partner"
          value={t.signedOff}
          detail={t.queried ? `${t.queried} queried` : isClub ? "None queried" : undefined}
        />
      </section>

      {report.value && (
        <section className="border-b py-6">
          <h2 className="text-sm font-semibold">Estimated value delivered</h2>
          <div className="mt-3 flex flex-wrap items-end gap-x-8 gap-y-3">
            <div>
              <p className="text-3xl font-semibold tabular-nums tracking-tight">{formatMoney(report.value.total, report.currency)}</p>
              <p className="text-xs text-muted-foreground">
                {formatMoney(report.value.deliverablesValue, report.currency)} in branding and content
                {report.value.benefitsValue > 0 && `, ${formatMoney(report.value.benefitsValue, report.currency)} in tickets and hospitality used`}
              </p>
            </div>
            {isClub && report.value.fee !== null && (
              <div>
                <p className="text-3xl font-semibold tabular-nums tracking-tight">{report.value.ratio ? `${report.value.ratio.toFixed(1)}×` : "–"}</p>
                <p className="text-xs text-muted-foreground">the fee for the same period ({formatMoney(report.value.fee, report.currency)}). Only your team sees this.</p>
              </div>
            )}
          </div>
          <p className="mt-3 text-xs text-muted-foreground">
            Based on {report.organisation}&apos;s rate card for what was delivered{report.period.to > report.today ? " so far" : ""}. An estimate, not an audited media value.
            {isClub && report.value.unpriced > 0 && ` ${report.value.unpriced} delivered items have no rate yet.`}
          </p>
        </section>
      )}

      {report.byPlacement.length > 0 && (
        <section className="border-b py-6">
          <h2 className="text-sm font-semibold">By placement</h2>
          <ul className="mt-3 flex flex-col gap-2">
            {report.byPlacement.map(([key, v]) => (
              <li key={key} className="grid grid-cols-[9rem_1fr_4rem] items-center gap-3 text-sm">
                <span>{PLACEMENT[key] ?? key}</span>
                <span className="h-2 overflow-hidden rounded-full bg-muted print:border">
                  <span
                    className="block h-full rounded-full bg-primary print:bg-black"
                    style={{ width: `${v.total ? (v.delivered / v.total) * 100 : 0}%` }}
                  />
                </span>
                <span className="text-right tabular-nums text-muted-foreground">
                  {v.delivered}/{v.total}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="py-6">
        <h2 className="text-sm font-semibold">Match by match</h2>
        {report.groups.length === 0 && (
          <p className="mt-3 text-sm text-muted-foreground">No deliverables were due in this period.</p>
        )}
        <div className="mt-3 flex flex-col gap-5">
          {report.groups.map((g) => (
            <div key={g.label + g.date} className="break-inside-avoid">
              <h3 className="flex items-baseline justify-between border-b pb-1 text-sm font-medium">
                <span>{g.label}</span>
                {g.date && <span className="font-normal text-muted-foreground">{fmtDay(g.date)}</span>}
              </h3>
              <table className="mt-1 w-full text-sm">
                <tbody>
                  {g.items.map((d) => (
                    <tr key={d.id} className="border-b border-dashed last:border-0">
                      <td className="py-1.5 pr-3 align-top">
                        {d.title}
                        <span className="block text-xs text-muted-foreground">
                          {PLACEMENT[d.placement ?? "other"]} · {d.source === "league" ? "League" : "Contract"}
                        </span>
                      </td>
                      <td className="w-28 py-1.5 pr-3 align-top text-xs">
                        <Status status={d.status} due={d.due_date} today={report.today} />
                      </td>
                      <td className="w-48 py-1.5 align-top text-xs">
                        {d.proof.length === 0 ? (
                          <span className="text-muted-foreground">{d.status === "delivered" ? "No proof attached" : ""}</span>
                        ) : (
                          <ul className="flex flex-col gap-0.5">
                            {d.proof.map((p) => (
                              <li key={p.id} className="flex items-center gap-1">
                                {p.url ? (
                                  <a href={p.url} target="_blank" rel="noreferrer" className="truncate text-primary hover:underline">
                                    {p.title || "Proof"}
                                  </a>
                                ) : (
                                  <span className="truncate">{p.title || p.note || "Proof"}</span>
                                )}
                                {p.partner_status === "approved" && <CheckCircle2 className="size-3 shrink-0 text-emerald-700" aria-label="Signed off" />}
                                {p.partner_status === "queried" && (
                                  <MessageSquareWarning className="size-3 shrink-0 text-amber-600" aria-label="Queried" />
                                )}
                              </li>
                            ))}
                          </ul>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ))}
        </div>
      </section>

      {images.length > 0 && (
        <section className="break-before-page border-t py-6">
          <h2 className="text-sm font-semibold">Proof photos</h2>
          <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-3">
            {images.map((p) => (
              <figure key={p.id} className="break-inside-avoid">
                {/* Signed, short-lived image links from private storage */}
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={p.url!} alt={p.title || p.deliverable} className="aspect-[4/3] w-full rounded-md border object-cover" />
                <figcaption className="mt-1 text-xs text-muted-foreground">
                  {p.deliverable} · {p.match}
                </figcaption>
              </figure>
            ))}
          </div>
        </section>
      )}

      {(report.activations.length > 0 || report.allocations.length > 0) && (
        <section className="grid gap-6 border-t py-6 sm:grid-cols-2">
          {report.activations.length > 0 && (
            <div className="break-inside-avoid">
              <h2 className="text-sm font-semibold">Activations</h2>
              <ul className="mt-2 flex flex-col gap-1.5 text-sm">
                {report.activations.map((a) => (
                  <li key={a.id} className="flex justify-between gap-3">
                    <span>
                      {a.title}
                      <span className="block text-xs text-muted-foreground">{fmtDate(a.date)}</span>
                    </span>
                    <span className="text-xs text-muted-foreground">
                      {a.status === "done" ? "Done" : `${a.stepsDone}/${a.steps} steps`}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}
          {report.allocations.length > 0 && (
            <div className="break-inside-avoid">
              <h2 className="text-sm font-semibold">Tickets and hospitality used</h2>
              <ul className="mt-2 flex flex-col gap-1.5 text-sm">
                {report.allocations.map((a) => (
                  <li key={a.id} className="flex justify-between gap-3">
                    <span>
                      {a.label}
                      <span className="block text-xs text-muted-foreground">{a.season}</span>
                    </span>
                    <span className="tabular-nums">
                      {a.used} of {a.total}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </section>
      )}

      {isClub && report.overdue.length > 0 && (
        <section className="border-t py-6 print:hidden">
          <h2 className="text-sm font-semibold text-destructive">Overdue (only you see this box)</h2>
          <ul className="mt-2 flex flex-col gap-1 text-sm">
            {report.overdue.map((d) => (
              <li key={d.id}>
                {d.title} <span className="text-muted-foreground">· due {fmtDate(d.due_date)}</span>
              </li>
            ))}
          </ul>
        </section>
      )}

      <footer className="border-t pt-4 text-xs text-muted-foreground">
        Prepared {fmtDateTime(report.generatedAt)} with Starko.
        {isClub && " The partner sees the same report in their hub, with only the proof you've shared with them."}
      </footer>
    </article>
  )
}
