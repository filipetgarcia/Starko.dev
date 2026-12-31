import type { Metadata } from "next"
import Link from "next/link"
import { notFound } from "next/navigation"
import { ExternalLink } from "lucide-react"

import { ActionForm, Field } from "@/components/action-form"
import { dealCategory, findClashes } from "@/lib/exclusivity"
import { Empty, PageHeader, Section, Stat, inputClass, selectClass, textareaClass } from "@/components/page-header"
import { Button, buttonVariants } from "@/components/ui/button"
import { fmtDate, fmtDateTime, relativeDue, todayIso } from "@/lib/format"
import { HealthCard } from "@/components/health-card"
import { STATUS_LABELS as PROPOSAL_LABELS, STATUS_STYLE as PROPOSAL_STYLE, totals, type Line, type ProposalStatus } from "@/lib/proposals"
import { createProposal } from "../../proposals/actions"
import { seasonOf } from "@/lib/reports"
import { getValueDelivered } from "@/lib/valuation"
import { getPartnerHealth } from "@/lib/health"
import { SIGNAL_LABELS, SIGNAL_STYLE, type Signal } from "@/lib/intel"
import { DEAL_COLUMNS, KIND_LABELS, OPEN_STAGES, STAGES, companyName, deliveryRecord, money as formatMoney, stageChance, type Deal } from "@/lib/pipeline"
import { currencySymbol } from "@/lib/money"
import { createAdminClient } from "@/lib/supabase/admin"
import { getWorkspace } from "@/lib/workspace"

import { addActivity, addContact, convertToPartner, deleteDeal, markLost, moveStage, removeContact, setNextStep, updateDeal } from "../actions"

export const metadata: Metadata = { title: "Deal" }

const ACTIVITY_LABELS: Record<string, string> = { note: "Note", call: "Call", email: "Email", meeting: "Meeting", stage: "Stage", system: "Starko" }

export default async function DealPage({ params }: PageProps<"/pipeline/[id]">) {
  const { id } = await params
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound()
  const workspace = await getWorkspace()
  const org = workspace.organisation!.id
  const supabase = createAdminClient()
  const { data } = await supabase.from("deals").select(DEAL_COLUMNS).eq("id", id).eq("organisation_id", org).maybeSingle()
  if (!data) notFound()
  const deal = data as unknown as Deal

  const [{ data: activities }, { data: intel }, { data: prospect }, { data: contract }, record, { data: proposals }] = await Promise.all([
    supabase.from("deal_activities").select("id, kind, body, created_by, created_at").eq("deal_id", id).order("created_at", { ascending: false }).limit(50),
    supabase
      .from("intel_items")
      .select("id, title, url, source, published_at, signal, suggested_action")
      .eq("organisation_id", org)
      .eq(deal.partner_id ? "partner_id" : "prospect_id", deal.partner_id ?? deal.prospect_id!)
      .neq("status", "dismissed")
      .order("published_at", { ascending: false, nullsFirst: false })
      .limit(5),
    deal.prospect_id
      ? supabase.from("prospects").select("contact_name, contact_email, website, sector, linkedin_url").eq("id", deal.prospect_id).maybeSingle()
      : Promise.resolve({ data: null }),
    deal.contract_id
      ? supabase.from("contracts").select("id, title, ends_on").eq("id", deal.contract_id).maybeSingle()
      : Promise.resolve({ data: null }),
    deal.partner_id ? deliveryRecord(org, deal.partner_id) : Promise.resolve(null),
    supabase
      .from("proposals")
      .select("id, title, status, years, discount_pct, created_at, proposal_lines(quantity, times, unit_price)")
      .eq("deal_id", id)
      .order("created_at", { ascending: false }),
  ])
  const { data: people } = await supabase
    .from("contacts")
    .select("id, name, role, email, phone, linkedin_url, notes, is_decision_maker")
    .eq("organisation_id", org)
    .eq(deal.partner_id ? "partner_id" : "prospect_id", deal.partner_id ?? deal.prospect_id!)
    .order("is_decision_maker", { ascending: false })
    .order("created_at")
  const [healthMap, valueMap] = deal.partner_id
    ? await Promise.all([getPartnerHealth(org, deal.partner_id), getValueDelivered(org, { from: seasonOf(todayIso()).from, to: todayIso() }, deal.partner_id)])
    : [null, null]
  const clashes = OPEN_STAGES.includes(deal.stage) ? await findClashes(org, dealCategory(deal), deal.partner_id) : []
  const health = deal.partner_id ? healthMap?.get(deal.partner_id) : undefined
  const value = deal.partner_id ? valueMap?.get(deal.partner_id) : undefined

  const today = todayIso()
  const currency = workspace.organisation!.currency
  const money = (n: number | null | undefined) => formatMoney(n, currency)
  const isOpen = OPEN_STAGES.includes(deal.stage)
  const name = companyName(deal)

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        eyebrow={
          <Link href="/pipeline" className="hover:underline">
            Pipeline
          </Link>
        }
        title={name}
        description={`${KIND_LABELS[deal.kind]} · ${deal.title}${deal.source ? ` · ${deal.source}` : ""}`}
        actions={
          deal.partner_id ? (
            <>
              <Link href={`/partners/${deal.partner_id}`} className={buttonVariants({ variant: "outline", size: "sm" })}>
                Partner
              </Link>
              <Link href={`/report/${deal.partner_id}`} className={buttonVariants({ variant: "outline", size: "sm" })}>
                Delivery report
              </Link>
            </>
          ) : undefined
        }
      />

      {clashes.map((c) => (
        <p key={c.contractId} className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-900">
          <span className="font-medium">Category clash:</span> {c.partner} is your exclusive {c.category.toLowerCase()} partner until {fmtDate(c.endsOn)}{" "}
          (<Link href={`/contracts/${c.contractId}`} className="underline">{c.contractTitle}</Link>). Check their contract before going further with {name}.
        </p>
      ))}

      <div className="grid gap-3 sm:grid-cols-3">
        <Stat label="Value per year" value={money(deal.annual_value)} detail={isOpen ? `${stageChance(deal.stage)}% chance at this stage` : undefined} />
        <Stat
          label="Expected to close"
          value={deal.expected_close ? `${fmtDate(deal.expected_close)}` : "–"}
          detail={deal.expected_close ? (isOpen ? relativeDue(deal.expected_close) : deal.expected_close.slice(0, 4)) : "Not set"}
        />
        <Stat
          label={contract ? "Current contract ends" : "Stage"}
          value={contract ? fmtDate(contract.ends_on) : (STAGES.find((s) => s.key === deal.stage)?.label ?? deal.stage)}
          detail={contract ? contract.title : deal.closed_at ? `Closed ${fmtDate(deal.closed_at)}` : undefined}
        />
      </div>

      <Section title="Stage">
        <div className="flex flex-wrap gap-1.5">
          {STAGES.filter((s) => s.key !== "lost").map((s) => (
            <form key={s.key} action={moveStage.bind(null, deal.id, s.key)}>
              <Button type="submit" size="sm" variant={deal.stage === s.key ? "default" : "outline"} disabled={deal.stage === s.key}>
                {s.label}
              </Button>
            </form>
          ))}
        </div>
        {deal.stage === "won" && !deal.partner_id && (
          <form action={convertToPartner.bind(null, deal.id)} className="mt-3 flex items-center gap-3 rounded-lg border border-emerald-200 bg-emerald-50 p-3">
            <p className="flex-1 text-sm text-emerald-900">Won. Add {name} as a partner and set up their contract, so Starko starts tracking delivery.</p>
            <Button type="submit" size="sm">
              Add as partner
            </Button>
          </form>
        )}
        {deal.stage === "won" && deal.partner_id && deal.kind !== "renewal" && (
          <p className="mt-3 text-sm text-muted-foreground">
            Won.{" "}
            <Link href={`/contracts?partner=${deal.partner_id}`} className="underline">
              Add the contract
            </Link>{" "}
            so the new rights are tracked.
          </p>
        )}
        {deal.stage === "won" && deal.kind === "renewal" && deal.partner_id && (
          <p className="mt-3 text-sm text-muted-foreground">
            Renewed.{" "}
            <Link href={`/contracts?partner=${deal.partner_id}`} className="underline">
              Add the new contract
            </Link>{" "}
            with its new dates and rights.
          </p>
        )}
        {deal.stage === "lost" && <p className="mt-3 text-sm text-muted-foreground">Lost{deal.lost_reason ? `: ${deal.lost_reason}` : ""}.</p>}
        {isOpen && (
          <details className="mt-3">
            <summary className="cursor-pointer text-xs text-muted-foreground">Mark as lost</summary>
            <div className="mt-2">
              <ActionForm action={markLost.bind(null, deal.id)} submitLabel="Mark lost" variant="outline">
                <Field label="Why?" hint="Helps you spot patterns: price, timing, went with a competitor…">
                  <input name="lost_reason" className={inputClass} />
                </Field>
              </ActionForm>
            </div>
          </details>
        )}
      </Section>

      <div className="grid gap-6 lg:grid-cols-[1fr_380px]">
        <div className="flex flex-col gap-6">
          <Section
            title="Proposals"
            actions={
              isOpen ? (
                <form action={createProposal.bind(null, deal.id)}>
                  <Button type="submit" size="sm" variant={proposals?.length ? "outline" : "default"}>
                    {proposals?.length ? "New version" : "Create proposal"}
                  </Button>
                </form>
              ) : undefined
            }
            flush
          >
            {proposals?.length ? (
              <ul className="divide-y">
                {proposals.map((pr) => (
                  <li key={pr.id}>
                    <Link href={`/proposals/${pr.id}`} className="flex items-center gap-3 px-4 py-2.5 text-sm hover:bg-muted/50">
                      <span className="min-w-0 flex-1 truncate">{pr.title}</span>
                      <span className="tabular-nums text-muted-foreground">
                        {money(totals(pr.proposal_lines as Line[], pr.discount_pct, pr.years).perYear)} a year
                      </span>
                      <span className={`rounded border px-1.5 py-0.5 text-[11px] font-medium ${PROPOSAL_STYLE[pr.status as ProposalStatus]}`}>
                        {PROPOSAL_LABELS[pr.status as ProposalStatus]}
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            ) : (
              <Empty>Build a priced package from your inventory and send it as a link they can accept.</Empty>
            )}
          </Section>

          {isOpen && (
            <Section title="Next step" description={deal.next_step_due && deal.next_step_due < today ? "This is overdue." : undefined}>
              <ActionForm action={setNextStep.bind(null, deal.id)} submitLabel="Save next step">
                <div className="flex flex-col gap-2 sm:flex-row">
                  <Field label="What">
                    <input name="next_step" defaultValue={deal.next_step ?? ""} className={inputClass} />
                  </Field>
                  <Field label="By">
                    <input name="next_step_due" type="date" defaultValue={deal.next_step_due ?? ""} className={inputClass} />
                  </Field>
                </div>
              </ActionForm>
            </Section>
          )}

          <Section title="Activity">
            <ActionForm action={addActivity.bind(null, deal.id)} submitLabel="Add" resetOnSuccess>
              <div className="flex flex-col gap-2 sm:flex-row">
                <select name="kind" defaultValue="note" className={`${selectClass} sm:w-32`} aria-label="Type">
                  <option value="note">Note</option>
                  <option value="call">Call</option>
                  <option value="email">Email</option>
                  <option value="meeting">Meeting</option>
                </select>
                <textarea name="body" rows={2} placeholder="What happened? e.g. Met Jo, keen on LED and hospitality, budget confirmed in March" className={textareaClass} />
              </div>
            </ActionForm>
            <ul className="mt-4 flex flex-col gap-3">
              {(activities ?? []).map((a) => (
                <li key={a.id} className="flex gap-3 text-sm">
                  <span className="w-16 shrink-0 text-xs text-muted-foreground">{ACTIVITY_LABELS[a.kind] ?? a.kind}</span>
                  <div className="min-w-0 flex-1">
                    <p className={a.kind === "stage" || a.kind === "system" ? "text-muted-foreground" : "whitespace-pre-wrap"}>{a.body}</p>
                    <p className="text-xs text-muted-foreground">
                      {fmtDateTime(a.created_at)}
                      {a.created_by ? ` · ${a.created_by}` : ""}
                    </p>
                  </div>
                </li>
              ))}
            </ul>
          </Section>
        </div>

        <div className="flex flex-col gap-6">
          {health && <HealthCard h={health} />}
          {record && (
            <Section title="Delivery record" description="What you've delivered for them so far. Lead with this in a renewal conversation.">
              {record.due ? (
                <dl className="grid grid-cols-2 gap-3 text-sm">
                  <div>
                    <dt className="text-xs text-muted-foreground">Delivered on time</dt>
                    <dd className="text-lg font-semibold tabular-nums">{record.rate}%</dd>
                    <dd className="text-xs text-muted-foreground">
                      {record.delivered} of {record.due} due so far
                    </dd>
                  </div>
                  <div>
                    <dt className="text-xs text-muted-foreground">Proof signed off</dt>
                    <dd className="text-lg font-semibold tabular-nums">
                      {record.signedOff}/{record.proof}
                    </dd>
                    <dd className="text-xs text-muted-foreground">{record.queried ? `${record.queried} queried` : "None queried"}</dd>
                  </div>
                  <div>
                    <dt className="text-xs text-muted-foreground">Tickets used</dt>
                    <dd className="text-lg font-semibold tabular-nums">{record.ticketsUsed}</dd>
                  </div>
                  {value && value.total > 0 && (
                    <div>
                      <dt className="text-xs text-muted-foreground">Value delivered this season</dt>
                      <dd className="text-lg font-semibold tabular-nums">{money(value.total)}</dd>
                      {value.ratio && <dd className="text-xs text-muted-foreground">{value.ratio.toFixed(1)}× the fee so far</dd>}
                    </div>
                  )}
                </dl>
              ) : (
                <p className="text-sm text-muted-foreground">Nothing due yet.</p>
              )}
            </Section>
          )}

          {prospect && (
            <Section title="Company">
              <dl className="flex flex-col gap-1.5 text-sm">
                {prospect.contact_name && <dd>{prospect.contact_name}</dd>}
                {prospect.contact_email && (
                  <dd>
                    <a href={`mailto:${prospect.contact_email}`} className="underline">
                      {prospect.contact_email}
                    </a>
                  </dd>
                )}
                {prospect.website && (
                  <dd>
                    <a href={prospect.website.startsWith("http") ? prospect.website : `https://${prospect.website}`} target="_blank" rel="noreferrer" className="underline">
                      {prospect.website}
                    </a>
                  </dd>
                )}
                {prospect.sector && <dd className="text-muted-foreground">{prospect.sector}</dd>}
                {!prospect.contact_name && !prospect.contact_email && !prospect.website && <dd className="text-muted-foreground">No details yet.</dd>}
              </dl>
            </Section>
          )}

          <Section title="People" description="Who you deal with there, and who signs off." flush>
            {people?.length ? (
              <ul className="divide-y">
                {people.map((p) => (
                  <li key={p.id} className="flex items-start justify-between gap-2 px-4 py-2.5 text-sm">
                    <div className="min-w-0">
                      <p className="font-medium">
                        {p.name}
                        {p.is_decision_maker && <span className="ml-1.5 rounded border border-emerald-200 bg-emerald-50 px-1 text-[11px] font-normal text-emerald-800">Decision maker</span>}
                      </p>
                      {p.role && <p className="text-xs text-muted-foreground">{p.role}</p>}
                      <p className="flex flex-wrap gap-x-2 text-xs">
                        {p.email && (
                          <a href={`mailto:${p.email}`} className="underline">
                            {p.email}
                          </a>
                        )}
                        {p.phone && <a href={`tel:${p.phone.replace(/\s/g, "")}`}>{p.phone}</a>}
                        {p.linkedin_url && (
                          <a href={p.linkedin_url} target="_blank" rel="noreferrer" className="underline">
                            LinkedIn
                          </a>
                        )}
                      </p>
                      {p.notes && <p className="mt-0.5 text-xs text-muted-foreground">{p.notes}</p>}
                    </div>
                    <form action={removeContact.bind(null, deal.id, p.id)}>
                      <button type="submit" aria-label={`Remove ${p.name}`} className="rounded px-1 text-muted-foreground hover:bg-muted hover:text-foreground">
                        ×
                      </button>
                    </form>
                  </li>
                ))}
              </ul>
            ) : (
              <Empty>No one added yet.</Empty>
            )}
            <details className="border-t">
              <summary className="cursor-pointer px-4 py-2.5 text-xs text-muted-foreground hover:text-foreground">Add a person</summary>
              <div className="px-4 pb-4">
                <ActionForm action={addContact.bind(null, deal.id)} submitLabel="Add person" resetOnSuccess>
                  <Field label="Name">
                    <input name="name" required className={inputClass} />
                  </Field>
                  <Field label="Role">
                    <input name="role" placeholder="e.g. Marketing director" className={inputClass} />
                  </Field>
                  <div className="flex flex-col gap-2 sm:flex-row">
                    <Field label="Email">
                      <input name="email" type="email" className={inputClass} />
                    </Field>
                    <Field label="Phone">
                      <input name="phone" className={inputClass} />
                    </Field>
                  </div>
                  <Field label="LinkedIn">
                    <input name="linkedin_url" placeholder="https://www.linkedin.com/in/…" className={inputClass} />
                  </Field>
                  <Field label="Notes">
                    <input name="notes" placeholder="e.g. Met at the business club, prefers calls" className={inputClass} />
                  </Field>
                  <label className="flex items-center gap-2 text-sm">
                    <input type="checkbox" name="is_decision_maker" /> Signs off the budget
                  </label>
                </ActionForm>
              </div>
            </details>
          </Section>

          <Section
            title="In the news"
            flush
            actions={
              <Link href="/intelligence" className="text-xs text-muted-foreground underline">
                All intelligence
              </Link>
            }
          >
            {intel?.length ? (
              <ul className="divide-y">
                {intel.map((i) => (
                  <li key={i.id} className="px-4 py-2.5">
                    <a href={i.url} target="_blank" rel="noreferrer" className="flex items-start gap-1.5 text-sm hover:underline">
                      <span className="flex-1">{i.title}</span>
                      <ExternalLink className="mt-0.5 size-3 shrink-0 text-muted-foreground" />
                    </a>
                    <p className="mt-1 flex items-center gap-2 text-xs text-muted-foreground">
                      <span className={`rounded border px-1.5 py-0.5 text-[11px] ${SIGNAL_STYLE[i.signal as Signal]}`}>{SIGNAL_LABELS[i.signal as Signal]}</span>
                      {i.source}
                      {i.published_at ? ` · ${fmtDate(i.published_at)}` : ""}
                    </p>
                  </li>
                ))}
              </ul>
            ) : (
              <Empty>No news found yet.</Empty>
            )}
          </Section>

          <Section title="Details">
            <ActionForm action={updateDeal.bind(null, deal.id)}>
              <Field label="Deal name">
                <input name="title" required defaultValue={deal.title} className={inputClass} />
              </Field>
              <Field label="Type">
                <select name="kind" defaultValue={deal.kind} className={selectClass}>
                  <option value="new">New business</option>
                  <option value="upsell">Upsell</option>
                  <option value="renewal">Renewal</option>
                </select>
              </Field>
              <Field label={`Value per year (${currencySymbol(currency)})`}>
                <input name="annual_value" inputMode="decimal" defaultValue={deal.annual_value ?? ""} className={inputClass} />
              </Field>
              <Field label="Expected to close">
                <input name="expected_close" type="date" defaultValue={deal.expected_close ?? ""} className={inputClass} />
              </Field>
              <Field label="Owner">
                <input name="owner_name" defaultValue={deal.owner_name ?? ""} className={inputClass} />
              </Field>
            </ActionForm>
            <details className="mt-4">
              <summary className="cursor-pointer text-xs text-muted-foreground">Delete this deal</summary>
              <div className="mt-2">
                <ActionForm action={deleteDeal.bind(null, deal.id)} submitLabel="Delete" variant="outline">
                  <label className="flex items-center gap-2 text-sm">
                    <input type="checkbox" name="confirm" /> Delete it and its activity
                  </label>
                </ActionForm>
              </div>
            </details>
          </Section>
        </div>
      </div>
    </div>
  )
}
