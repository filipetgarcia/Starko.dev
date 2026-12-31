import type { Metadata } from "next"
import Link from "next/link"
import { ChevronRight } from "lucide-react"

import { Empty, PageHeader, Section } from "@/components/page-header"
import { todayIso } from "@/lib/format"
import { PERIOD_OPTIONS, readPeriod } from "@/lib/reports"
import { formatMoney } from "@/lib/money"
import { createAdminClient } from "@/lib/supabase/admin"
import { getValueDelivered } from "@/lib/valuation"
import { getWorkspace } from "@/lib/workspace"

export const metadata: Metadata = { title: "Reports" }

const fmtLong = (iso: string) =>
  new Date(`${iso}T12:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" })

export default async function ReportsPage({ searchParams }: PageProps<"/reports">) {
  const workspace = await getWorkspace()
  const org = workspace.organisation!.id
  const period = readPeriod(await searchParams)
  const supabase = createAdminClient()
  const valueTo = period.to < todayIso() ? period.to : todayIso()
  const [{ data: partners }, { data: obligations }, values] = await Promise.all([
    supabase.from("partners").select("id, name, tier").eq("organisation_id", org).order("name"),
    supabase
      .from("obligations")
      .select("partner_id, status, due_date, proof(id, partner_status)")
      .eq("organisation_id", org)
      .gte("due_date", period.from)
      .lte("due_date", period.to),
    getValueDelivered(org, { from: period.from, to: valueTo }),
  ])
  const currency = workspace.organisation!.currency

  const today = todayIso()
  const stats = new Map<string, { total: number; delivered: number; proof: number; signed: number; overdue: number }>()
  for (const o of obligations ?? []) {
    if (!o.partner_id) continue
    const s = stats.get(o.partner_id) ?? { total: 0, delivered: 0, proof: 0, signed: 0, overdue: 0 }
    const proof = (o.proof ?? []) as { partner_status: string }[]
    s.total++
    if (o.status === "delivered") s.delivered++
    if (o.status === "delivered" && proof.length) s.proof++
    s.signed += proof.filter((p) => p.partner_status === "approved").length
    if (o.status !== "delivered" && o.due_date < today) s.overdue++
    stats.set(o.partner_id, s)
  }
  const all = [...stats.values()].reduce(
    (a, s) => ({ total: a.total + s.total, delivered: a.delivered + s.delivered, overdue: a.overdue + s.overdue }),
    { total: 0, delivered: 0, overdue: 0 }
  )

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Reports"
        description="Delivery reports for each partner: what was owed, what was delivered, and the proof. Print them, save as PDF, or let partners open theirs from their hub."
      />
      <nav className="flex flex-wrap gap-1 text-sm">
        {PERIOD_OPTIONS.map(([key, label]) => (
          <Link
            key={key}
            href={`/reports?period=${key}`}
            className={`rounded-md px-2.5 py-1 ${period.key === key ? "bg-primary/10 font-medium text-primary" : "text-muted-foreground hover:bg-muted"}`}
          >
            {label}
          </Link>
        ))}
        <span className="px-2.5 py-1 text-muted-foreground">
          {fmtLong(period.from)} to {fmtLong(period.to)} · {all.delivered} of {all.total} delivered
          {all.overdue ? ` · ${all.overdue} overdue` : ""}
        </span>
      </nav>

      <Section title="Partners" flush>
        {partners?.length ? (
          <ul className="divide-y">
            {partners.map((p) => {
              const s = stats.get(p.id)
              return (
                <li key={p.id}>
                  <Link
                    href={`/report/${p.id}?period=${period.key}${period.key === "custom" ? `&from=${period.from}&to=${period.to}` : ""}`}
                    className="flex items-center gap-4 px-4 py-3 hover:bg-muted/50"
                  >
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium">{p.name}</p>
                      <p className="truncate text-xs text-muted-foreground">
                        {p.tier}
                        {s && (
                          <span className="sm:hidden">
                            {" "}
                            · {s.delivered}/{s.total} delivered{s.overdue ? ` · ${s.overdue} overdue` : ""}
                            {values.get(p.id)?.total ? ` · ${formatMoney(values.get(p.id)!.total, currency)} value` : ""}
                          </span>
                        )}
                      </p>
                    </div>
                    {s ? (
                      <div className="hidden gap-6 text-right text-xs text-muted-foreground sm:flex">
                        <span>
                          <span className="block text-sm font-medium text-foreground tabular-nums">
                            {s.delivered}/{s.total}
                          </span>
                          delivered
                        </span>
                        <span>
                          <span className="block text-sm font-medium text-foreground tabular-nums">{s.proof}</span>
                          with proof
                        </span>
                        <span>
                          <span className="block text-sm font-medium text-foreground tabular-nums">{s.signed}</span>
                          signed off
                        </span>
                        {values.get(p.id)?.total ? (
                          <span>
                            <span className="block text-sm font-medium text-foreground tabular-nums">{formatMoney(values.get(p.id)!.total, currency)}</span>
                            {values.get(p.id)!.ratio ? `value · ${values.get(p.id)!.ratio!.toFixed(1)}× fee` : "value"}
                          </span>
                        ) : null}
                        <span>
                          <span className={`block text-sm font-medium tabular-nums ${s.overdue ? "text-destructive" : "text-foreground"}`}>
                            {s.overdue}
                          </span>
                          overdue
                        </span>
                      </div>
                    ) : (
                      <span className="text-xs text-muted-foreground">Nothing due in this period</span>
                    )}
                    <ChevronRight className="size-4 text-muted-foreground" />
                  </Link>
                </li>
              )
            })}
          </ul>
        ) : (
          <Empty>No partners yet.</Empty>
        )}
      </Section>
    </div>
  )
}
