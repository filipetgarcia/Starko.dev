import type { Metadata } from "next"
import Link from "next/link"
import { ChevronRight } from "lucide-react"

import { Empty, PageHeader, Section, Stat } from "@/components/page-header"
import { fmtDate } from "@/lib/format"
import { formatMoney } from "@/lib/money"
import { STATUS_LABELS, STATUS_STYLE, totals, type Line, type ProposalStatus } from "@/lib/proposals"
import { createAdminClient } from "@/lib/supabase/admin"
import { getWorkspace } from "@/lib/workspace"

export const metadata: Metadata = { title: "Proposals" }

export default async function ProposalsPage() {
  const workspace = await getWorkspace()
  const org = workspace.organisation!.id
  const { data } = await createAdminClient()
    .from("proposals")
    .select(
      "id, title, status, years, discount_pct, sent_at, viewed_at, responded_at, created_at, deal_id, deals(partners(name), prospects(name)), proposal_lines(quantity, times, unit_price)"
    )
    .eq("organisation_id", org)
    .order("created_at", { ascending: false })
  type Row = {
    id: string
    title: string
    status: ProposalStatus
    years: number
    discount_pct: number
    sent_at: string | null
    viewed_at: string | null
    responded_at: string | null
    created_at: string
    deals: { partners: { name: string } | null; prospects: { name: string } | null } | null
    proposal_lines: Line[]
  }
  const rows = ((data ?? []) as unknown as Row[]).map((r) => ({ ...r, t: totals(r.proposal_lines, r.discount_pct, r.years) }))
  const money = (n: number) => formatMoney(n, workspace.organisation!.currency)
  const out = rows.filter((r) => r.status === "sent" || r.status === "viewed")
  const accepted = rows.filter((r) => r.status === "accepted")
  const decided = rows.filter((r) => r.status === "accepted" || r.status === "declined")

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Proposals"
        description="Priced packages from your inventory and rate card, sent as a link the company can accept. Start one from a deal in the pipeline."
      />
      <div className="grid gap-3 sm:grid-cols-3">
        <Stat label="Waiting for an answer" value={out.length} detail={out.length ? `${money(out.reduce((n, r) => n + r.t.perYear, 0))} a year` : undefined} />
        <Stat label="Accepted" value={accepted.length} detail={accepted.length ? `${money(accepted.reduce((n, r) => n + r.t.perYear, 0))} a year` : undefined} />
        <Stat label="Win rate" value={decided.length ? `${Math.round((accepted.length / decided.length) * 100)}%` : "–"} detail={`of ${decided.length} answered`} />
      </div>
      <Section title="All proposals" flush>
        {rows.length ? (
          <ul className="divide-y">
            {rows.map((r) => (
              <li key={r.id}>
                <Link href={`/proposals/${r.id}`} className="flex items-center gap-3 px-4 py-3 hover:bg-muted/50">
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium">{r.deals?.partners?.name ?? r.deals?.prospects?.name}</p>
                    <p className="truncate text-xs text-muted-foreground">
                      {r.title} · {r.responded_at ? `answered ${fmtDate(r.responded_at)}` : r.viewed_at ? `opened ${fmtDate(r.viewed_at)}` : r.sent_at ? `sent ${fmtDate(r.sent_at)}` : `started ${fmtDate(r.created_at)}`}
                    </p>
                  </div>
                  <span className="text-sm tabular-nums">{money(r.t.perYear)}</span>
                  <span className={`rounded border px-1.5 py-0.5 text-[11px] font-medium ${STATUS_STYLE[r.status]}`}>{STATUS_LABELS[r.status]}</span>
                  <ChevronRight className="size-4 text-muted-foreground" />
                </Link>
              </li>
            ))}
          </ul>
        ) : (
          <Empty>No proposals yet. Open a deal in the pipeline and choose Create proposal.</Empty>
        )}
      </Section>
    </div>
  )
}
