import type { Metadata } from "next"
import Link from "next/link"
import { CalendarClock, RefreshCw } from "lucide-react"

import { ActionForm, Field } from "@/components/action-form"
import { Empty, PageHeader, Section, Stat, inputClass, selectClass } from "@/components/page-header"
import { Badge } from "@/components/ui/badge"
import { addDays, fmtDate, relativeDue, todayIso } from "@/lib/format"
import {
  DEAL_COLUMNS,
  KIND_LABELS,
  OPEN_STAGES,
  STAGES,
  companyName,
  ensureRenewals,
  money as formatMoney,
  stageChance,
  type Deal,
} from "@/lib/pipeline"
import { currencySymbol } from "@/lib/money"
import { createAdminClient } from "@/lib/supabase/admin"
import { getWorkspace } from "@/lib/workspace"

import { createDeal } from "./actions"

export const metadata: Metadata = { title: "Pipeline" }

const KIND_STYLE: Record<string, string> = {
  renewal: "border-amber-200 bg-amber-50 text-amber-800",
  upsell: "border-sky-200 bg-sky-50 text-sky-800",
  new: "border-emerald-200 bg-emerald-50 text-emerald-800",
}

export default async function PipelinePage({ searchParams }: PageProps<"/pipeline">) {
  const { show } = await searchParams
  const workspace = await getWorkspace()
  const org = workspace.organisation!.id
  const created = await ensureRenewals(org)
  const supabase = createAdminClient()
  const [{ data }, { data: partners }] = await Promise.all([
    supabase.from("deals").select(DEAL_COLUMNS).eq("organisation_id", org).order("expected_close", { nullsFirst: false }),
    supabase.from("partners").select("id, name").eq("organisation_id", org).order("name"),
  ])
  const deals = (data ?? []) as unknown as Deal[]
  const today = todayIso()
  const currency = workspace.organisation!.currency
  const money = (n: number | null | undefined) => formatMoney(n, currency)
  const open = deals.filter((d) => OPEN_STAGES.includes(d.stage))
  const value = open.reduce((n, d) => n + Number(d.annual_value ?? 0), 0)
  const weighted = open.reduce((n, d) => n + (Number(d.annual_value ?? 0) * stageChance(d.stage)) / 100, 0)
  const renewals = open.filter((d) => d.kind === "renewal")
  const seasonStart = `${Number(today.slice(5, 7)) >= 7 ? today.slice(0, 4) : Number(today.slice(0, 4)) - 1}-07-01`
  const won = deals.filter((d) => d.stage === "won" && (d.closed_at ?? "") >= seasonStart)
  const closed = deals.filter((d) => !OPEN_STAGES.includes(d.stage))
  const due = open
    .filter((d) => d.next_step && d.next_step_due && d.next_step_due <= addDays(today, 7))
    .sort((a, b) => (a.next_step_due ?? "").localeCompare(b.next_step_due ?? ""))
  const noStep = open.filter((d) => !d.next_step)

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Pipeline"
        description="Renewals and new business in one place. Renewals are added for you six months before a contract ends, with the partner's delivery record ready for the conversation."
      />

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Stat label="Open pipeline" value={money(value)} detail={`${open.length === 1 ? "1 deal" : `${open.length} deals`}, per year`} />
        <Stat label="Weighted" value={money(weighted)} detail="Value × chance at each stage" />
        <Stat
          label="Renewals in progress"
          value={renewals.length}
          detail={renewals.length ? `${money(renewals.reduce((n, d) => n + Number(d.annual_value ?? 0), 0))} up for renewal` : "None due in the next six months"}
        />
        <Stat label="Won this season" value={money(won.reduce((n, d) => n + Number(d.annual_value ?? 0), 0))} detail={won.length === 1 ? "1 deal" : `${won.length} deals`} />
      </div>

      {created > 0 && (
        <p className="flex items-center gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">
          <RefreshCw className="size-4" /> {created === 1 ? "1 renewal was" : `${created} renewals were`} added from contracts ending in the next six months.
        </p>
      )}

      {(due.length > 0 || noStep.length > 0) && (
        <Section title="Needs you this week" flush>
          <ul className="divide-y">
            {due.map((d) => (
              <li key={d.id}>
                <Link href={`/pipeline/${d.id}`} className="flex items-center gap-3 px-4 py-2.5 hover:bg-muted/50">
                  <CalendarClock className={`size-4 shrink-0 ${d.next_step_due! < today ? "text-red-600" : "text-muted-foreground"}`} />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm">{d.next_step}</p>
                    <p className="truncate text-xs text-muted-foreground">{companyName(d)} · {d.title}</p>
                  </div>
                  <span className={`shrink-0 text-xs ${d.next_step_due! < today ? "font-medium text-red-600" : "text-muted-foreground"}`}>
                    {relativeDue(d.next_step_due!)}
                  </span>
                </Link>
              </li>
            ))}
            {noStep.map((d) => (
              <li key={d.id}>
                <Link href={`/pipeline/${d.id}`} className="flex items-center gap-3 px-4 py-2.5 hover:bg-muted/50">
                  <CalendarClock className="size-4 shrink-0 text-muted-foreground" />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm text-muted-foreground">No next step set</p>
                    <p className="truncate text-xs text-muted-foreground">{companyName(d)} · {d.title}</p>
                  </div>
                </Link>
              </li>
            ))}
          </ul>
        </Section>
      )}

      <div className="-mx-4 overflow-x-auto px-4 pb-2 md:mx-0 md:px-0">
        <div className="grid min-w-[1000px] grid-cols-5 gap-3">
          {STAGES.filter((s) => OPEN_STAGES.includes(s.key)).map((stage) => {
            const inStage = open.filter((d) => d.stage === stage.key)
            const total = inStage.reduce((n, d) => n + Number(d.annual_value ?? 0), 0)
            return (
              <div key={stage.key} className="flex flex-col gap-2 rounded-xl border bg-muted/30 p-2">
                <div className="flex items-baseline justify-between px-1">
                  <p className="text-sm font-medium">
                    {stage.label} <span className="text-muted-foreground">{inStage.length}</span>
                  </p>
                  <p className="text-xs tabular-nums text-muted-foreground">{total ? money(total) : ""}</p>
                </div>
                {inStage.map((d) => (
                  <Link key={d.id} href={`/pipeline/${d.id}`} className="rounded-lg border bg-card p-2.5 shadow-xs hover:border-foreground/20">
                    <p className="truncate text-sm font-medium">{companyName(d)}</p>
                    <p className="truncate text-xs text-muted-foreground">{d.title}</p>
                    <div className="mt-2 flex items-center justify-between gap-2">
                      <span className={`rounded border px-1.5 py-0.5 text-[11px] ${KIND_STYLE[d.kind]}`}>{KIND_LABELS[d.kind]}</span>
                      <span className="text-xs tabular-nums">{money(d.annual_value)}</span>
                    </div>
                    {d.expected_close && (
                      <p className={`mt-1 text-[11px] ${d.expected_close < today ? "text-red-600" : "text-muted-foreground"}`}>
                        Close by {fmtDate(d.expected_close)} {d.expected_close.slice(0, 4)}
                      </p>
                    )}
                  </Link>
                ))}
                {!inStage.length && <p className="px-1 py-3 text-center text-xs text-muted-foreground">Nothing here</p>}
              </div>
            )
          })}
        </div>
      </div>

      <Section title="Add a deal" description="For a new company, type its name: it's added as a prospect and Starko starts watching the news for it.">
        <ActionForm action={createDeal} submitLabel="Add deal">
          <div className="flex flex-col gap-2 sm:flex-row">
            <Field label="Existing partner">
              <select name="partner_id" defaultValue="" className={selectClass}>
                <option value="">None: a new company</option>
                {(partners ?? []).map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Or a new company">
              <input name="company" placeholder="e.g. Harbourside Motors" className={inputClass} />
            </Field>
            <Field label="Type">
              <select name="kind" defaultValue="new" className={selectClass}>
                <option value="new">New business</option>
                <option value="upsell">Upsell</option>
                <option value="renewal">Renewal</option>
              </select>
            </Field>
          </div>
          <div className="flex flex-col gap-2 sm:flex-row">
            <Field label="Deal name">
              <input name="title" placeholder="e.g. Shirt sleeve 2027–29" className={inputClass} />
            </Field>
            <Field label={`Value per year (${currencySymbol(currency)})`}>
              <input name="annual_value" inputMode="decimal" className={inputClass} />
            </Field>
            <Field label="Expected to close">
              <input name="expected_close" type="date" className={inputClass} />
            </Field>
          </div>
          <div className="flex flex-col gap-2 sm:flex-row">
            <Field label="Contact name" hint="New companies only">
              <input name="contact_name" className={inputClass} />
            </Field>
            <Field label="Contact email">
              <input name="contact_email" type="email" className={inputClass} />
            </Field>
            <Field label="Website">
              <input name="website" placeholder="harbourside.example" className={inputClass} />
            </Field>
          </div>
          <div className="flex flex-col gap-2 sm:flex-row">
            <Field label="Next step">
              <input name="next_step" placeholder="e.g. Intro call with their marketing lead" className={inputClass} />
            </Field>
            <Field label="By">
              <input name="next_step_due" type="date" defaultValue={addDays(today, 7)} className={inputClass} />
            </Field>
          </div>
        </ActionForm>
      </Section>

      <Section
        title="Closed"
        flush
        actions={
          <Link href={show === "closed" ? "/pipeline" : "/pipeline?show=closed"} scroll={false} className="text-xs text-muted-foreground underline">
            {show === "closed" ? "Hide" : `Show ${closed.length}`}
          </Link>
        }
      >
        {show !== "closed" ? (
          <Empty>{won.length} won and {closed.filter((d) => d.stage === "lost").length} lost in total.</Empty>
        ) : closed.length ? (
          <ul className="divide-y">
            {closed.map((d) => (
              <li key={d.id}>
                <Link href={`/pipeline/${d.id}`} className="flex items-center gap-3 px-4 py-2.5 hover:bg-muted/50">
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm">{companyName(d)}</p>
                    <p className="truncate text-xs text-muted-foreground">
                      {d.title}
                      {d.lost_reason ? ` · ${d.lost_reason}` : ""}
                    </p>
                  </div>
                  <span className="text-xs tabular-nums">{money(d.annual_value)}</span>
                  <Badge variant={d.stage === "won" ? "secondary" : "outline"}>{d.stage === "won" ? "Won" : "Lost"}</Badge>
                </Link>
              </li>
            ))}
          </ul>
        ) : (
          <Empty>Nothing closed yet.</Empty>
        )}
      </Section>
    </div>
  )
}
