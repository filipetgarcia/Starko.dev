import type { Metadata } from "next"
import Link from "next/link"
import { notFound } from "next/navigation"
import { ArrowDown, ArrowLeft, ArrowUp, Printer } from "lucide-react"

import { ActionForm, Field } from "@/components/action-form"
import { ContractFields, RightFields } from "@/components/contract-fields"
import { Empty, inputClass, PageHeader, Section, selectClass, Stat, textareaClass } from "@/components/page-header"
import { Badge } from "@/components/ui/badge"
import { describeRight, PLACEMENT_LABELS, RIGHT_COLUMNS, type Right } from "@/lib/contracts"
import { fmtDate, todayIso } from "@/lib/format"
import { formatMoney } from "@/lib/money"
import { PaymentList } from "@/components/payment-list"
import { FREQUENCIES, getPayments } from "@/lib/payments"
import { createAdminClient } from "@/lib/supabase/admin"
import { addPayment, generateSchedule } from "../../payments/actions"
import { getWorkspace } from "@/lib/workspace"
import { CLAUSE_COLUMNS, fillClause, sameWording, type Clause, type ContractClause } from "@/lib/clauses"
import { findClashes } from "@/lib/exclusivity"
import { unitLabel } from "@/lib/inventory"
import { buttonVariants } from "@/components/ui/button"
import {
  addClause,
  addStandardClauses,
  markSigned,
  moveContractClause,
  removeContractClause,
  resetContractClause,
  updateContractClause,
} from "../../clauses/actions"

import { addRight, deleteContract, deleteRight, syncNow, updateContract, updateRight } from "../actions"

export const metadata: Metadata = { title: "Contract" }

const longDate = (iso: string) => `${fmtDate(iso)} ${iso.slice(0, 4)}`

export default async function ContractPage({ params }: PageProps<"/contracts/[id]">) {
  const { id } = await params
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound()
  const workspace = await getWorkspace()
  const money = (n: number) => formatMoney(n, workspace.organisation!.currency)
  const org = workspace.organisation!.id
  const supabase = createAdminClient()
  const { data: contract } = await supabase
    .from("contracts")
    .select("id, title, starts_on, ends_on, annual_value, status, notes, track_from, partner_id, category_exclusive, signed_on, proposal_id, partners(name, category)")
    .eq("id", id)
    .eq("organisation_id", org)
    .maybeSingle()
  if (!contract) notFound()

  const partnerInfo = contract.partners as unknown as { name: string; category: string | null }
  const [{ data: rightsData }, { data: inventory }, payments, { data: clauseData }, { data: libraryData }, clashes] = await Promise.all([
    supabase.from("contract_rights").select(RIGHT_COLUMNS).eq("contract_id", id).order("position"),
    supabase.from("inventory_items").select("id, name, unit").eq("organisation_id", org).order("name"),
    getPayments(org, { contractId: id }),
    supabase.from("contract_clauses").select("id, clause_id, title, body, position").eq("contract_id", id).order("position").order("created_at"),
    supabase.from("clauses").select(CLAUSE_COLUMNS).eq("organisation_id", org).order("position").order("title"),
    contract.status === "ended" ? Promise.resolve([]) : findClashes(org, partnerInfo.category, contract.partner_id),
  ])
  const contractClauses = (clauseData ?? []) as ContractClause[]
  const library = (libraryData ?? []) as Clause[]
  const libById = new Map(library.map((c) => [c.id, c]))
  const notYetIn = library.filter((c) => !contractClauses.some((cc) => cc.clause_id === c.id))
  const fill = {
    partner: partnerInfo.name,
    club: workspace.organisation!.name,
    start: longDate(contract.starts_on),
    end: longDate(contract.ends_on),
    fee: contract.annual_value !== null ? formatMoney(Number(contract.annual_value), workspace.organisation!.currency) : "{fee}",
  }
  const scheduled = payments.reduce((n, p) => n + Number(p.amount), 0)
  const paid = payments.filter((p) => p.status === "paid").reduce((n, p) => n + Number(p.amount), 0)
  const rights = (rightsData ?? []) as Right[]
  const rightIds = rights.map((r) => r.id)
  const [{ data: obligations }, { data: allocations }] = rightIds.length
    ? await Promise.all([
        supabase.from("obligations").select("contract_right_id, status, due_date").in("contract_right_id", rightIds),
        supabase.from("allocations").select("id, contract_right_id, total, allocation_requests(quantity, status)").in("contract_right_id", rightIds),
      ])
    : [{ data: [] }, { data: [] }]

  const today = todayIso()
  const stats = new Map<string, { total: number; done: number; overdue: number }>()
  for (const o of obligations ?? []) {
    const s = stats.get(o.contract_right_id!) ?? { total: 0, done: 0, overdue: 0 }
    s.total++
    if (o.status === "delivered") s.done++
    else if (o.due_date < today) s.overdue++
    stats.set(o.contract_right_id!, s)
  }
  const used = new Map<string, number>()
  for (const a of allocations ?? []) {
    const reqs = (a.allocation_requests ?? []) as { quantity: number; status: string }[]
    used.set(a.contract_right_id!, reqs.filter((r) => r.status === "confirmed").reduce((n, r) => n + r.quantity, 0))
  }
  const all = [...stats.values()].reduce((a, s) => ({ total: a.total + s.total, done: a.done + s.done, overdue: a.overdue + s.overdue }), {
    total: 0,
    done: 0,
    overdue: 0,
  })
  const partnerName = partnerInfo.name
  const items = inventory ?? []
  const itemName = new Map(items.map((i) => [i.id, i]))

  return (
    <div className="flex flex-col gap-6">
      <Link href="/contracts" className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-4" /> Contracts
      </Link>
      <PageHeader
        eyebrow={<Link href={`/partners/${contract.partner_id}`} className="hover:underline">{partnerName}</Link>}
        title={contract.title}
        description={`${longDate(contract.starts_on)} to ${longDate(contract.ends_on)}${contract.track_from && contract.track_from > contract.starts_on ? ` · tracked from ${longDate(contract.track_from)}` : ""}${contract.annual_value !== null ? ` · ${money(Number(contract.annual_value))} a year` : ""}`}
        actions={
          <>
            <Badge variant={contract.status === "active" ? "secondary" : "outline"}>
              {contract.status === "active" ? "Active" : contract.status === "draft" ? "Draft" : "Ended"}
            </Badge>
            {contract.category_exclusive && <Badge variant="outline">Exclusive{partnerInfo.category ? `: ${partnerInfo.category}` : ""}</Badge>}
            <Link href={`/print/contract/${id}`} target="_blank" className={buttonVariants({ variant: "outline", size: "sm" })}>
              <Printer /> Print contract
            </Link>
            {contract.status === "active" && (
              <ActionForm action={syncNow.bind(null, id)} submitLabel="Bring up to date" variant="outline" className="flex items-center gap-2">
                {null}
              </ActionForm>
            )}
          </>
        }
      />

      {clashes.map((c) => (
        <p key={c.contractId} className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-900">
          <span className="font-medium">Category clash:</span> {c.partner} is your exclusive {c.category.toLowerCase()} partner until {fmtDate(c.endsOn)}{" "}
          (<Link href={`/contracts/${c.contractId}`} className="underline">{c.contractTitle}</Link>), and {partnerInfo.name} is in the same category.
        </p>
      ))}

      {contract.status === "draft" && (
        <div className="flex flex-col gap-3 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900 sm:flex-row sm:items-end sm:justify-between">
          <p>This is a draft, so no deliverables are created yet. Print it for signature, then mark it as signed.</p>
          <ActionForm action={markSigned.bind(null, id)} submitLabel="Mark as signed" className="flex items-end gap-2">
            <Field label="Signed on">
              <input name="signed_on" type="date" defaultValue={today} className={`${inputClass} bg-white`} />
            </Field>
          </ActionForm>
        </div>
      )}

      <div className="grid gap-3 sm:grid-cols-3">
        <Stat label="Rights" value={rights.length} detail={`${rights.filter((r) => r.kind === "allocation").length} allocations`} />
        <Stat label="Deliverables created" value={all.total} detail={`${all.done} delivered so far`} />
        <Stat label="Overdue" value={all.overdue} detail={all.overdue ? "From this contract" : "Nothing overdue"} />
      </div>

      <Section title="Rights in this contract" description="Change a right and its future deliverables update. Anything already delivered stays as it was." flush>
        {rights.length ? (
          <ul className="divide-y">
            {rights.map((r) => {
              const s = stats.get(r.id)
              const item = r.inventory_item_id ? itemName.get(r.inventory_item_id) : undefined
              return (
                <li key={r.id}>
                  <details>
                    <summary className="flex cursor-pointer flex-wrap items-center justify-between gap-2 px-4 py-3 hover:bg-muted/50">
                      <span className="min-w-0">
                        <span className="block text-sm font-medium">{r.title}</span>
                        <span className="block text-xs text-muted-foreground">
                          {describeRight(r)}
                          {r.kind === "deliverable" && ` · ${PLACEMENT_LABELS[r.placement ?? "other"]}`}
                          {r.source === "league" && " · League"}
                          {item && ` · uses ${r.units ?? 1} ${unitLabel(r.units ?? 1, item.unit)} of ${item.name}`}
                        </span>
                      </span>
                      <span className="text-xs text-muted-foreground">
                        {r.kind === "allocation"
                          ? `${used.get(r.id) ?? 0} of ${r.quantity} used`
                          : s
                            ? `${s.done}/${s.total} delivered${s.overdue ? ` · ${s.overdue} overdue` : ""}`
                            : contract.status === "active"
                              ? "No matching matches yet"
                              : "Not generated"}
                      </span>
                    </summary>
                    <div className="flex flex-col gap-3 border-t bg-muted/20 px-4 py-4">
                      <ActionForm action={updateRight.bind(null, r.id)} submitLabel="Save right">
                        <RightFields kind={r.kind} r={r} inventory={items} />
                      </ActionForm>
                      <ActionForm action={deleteRight.bind(null, r.id)} submitLabel="Remove this right" variant="outline" className="flex items-center gap-2">
                        {null}
                      </ActionForm>
                    </div>
                  </details>
                </li>
              )
            })}
          </ul>
        ) : (
          <Empty>No rights yet. Add what the partner gets below.</Empty>
        )}
      </Section>

      <Section
        title="Payments"
        description={
          payments.length
            ? `${formatMoney(paid, workspace.organisation!.currency)} paid of ${formatMoney(scheduled, workspace.organisation!.currency)} scheduled`
            : "When the partner pays. Overdue payments show in the morning email and the partner's health score."
        }
        flush
      >
        {payments.length > 0 && <PaymentList payments={payments} currency={workspace.organisation!.currency} today={todayIso()} />}
        <div className={`flex flex-col gap-4 px-4 py-4 ${payments.length ? "border-t" : ""}`}>
          {!payments.some((p) => p.status !== "planned") && (
            <ActionForm action={generateSchedule.bind(null, id)} submitLabel={payments.length ? "Replace the schedule" : "Create schedule"} variant={payments.length ? "outline" : "default"}>
              <div className="flex flex-col gap-2 sm:flex-row">
                <Field label="They pay">
                  <select name="frequency" defaultValue="quarter" className={selectClass}>
                    {Object.entries(FREQUENCIES).map(([k, f]) => (
                      <option key={k} value={k}>
                        {f.label}
                      </option>
                    ))}
                  </select>
                </Field>
                <Field label="First payment due">
                  <input name="first_due" type="date" defaultValue={contract.starts_on} className={inputClass} />
                </Field>
              </div>
            </ActionForm>
          )}
          <details>
            <summary className="cursor-pointer text-xs text-muted-foreground">Add a single payment</summary>
            <div className="mt-2">
              <ActionForm action={addPayment.bind(null, id)} submitLabel="Add payment" resetOnSuccess>
                <div className="flex flex-col gap-2 sm:flex-row">
                  <Field label="Due">
                    <input name="due_date" type="date" required className={inputClass} />
                  </Field>
                  <Field label="Amount">
                    <input name="amount" inputMode="decimal" required className={inputClass} />
                  </Field>
                  <Field label="Note">
                    <input name="note" placeholder="e.g. Signing fee" className={inputClass} />
                  </Field>
                </div>
              </ActionForm>
            </div>
          </details>
        </div>
      </Section>

      <Section
        title="Clauses"
        description="Wording from your clause library. Each contract keeps its own copy, and you can see where it differs from the standard."
        flush
      >
        {contractClauses.length ? (
          <ol className="divide-y">
            {contractClauses.map((cc, i) => {
              const lib = cc.clause_id ? libById.get(cc.clause_id) : undefined
              const state = !cc.clause_id ? "one-off" : !lib ? "removed" : sameWording(lib.body, cc.body) ? "standard" : "changed"
              return (
                <li key={cc.id}>
                  <details>
                    <summary className="flex cursor-pointer items-start justify-between gap-3 px-4 py-3 text-sm hover:bg-muted/50">
                      <span className="min-w-0">
                        <span className="font-medium">
                          {i + 1}. {cc.title}
                        </span>
                        <span className="mt-0.5 line-clamp-2 block text-muted-foreground">{fillClause(cc.body, fill)}</span>
                      </span>
                      <span
                        className={`shrink-0 rounded border px-1.5 py-0.5 text-[11px] font-medium ${
                          state === "standard"
                            ? "border-emerald-200 bg-emerald-50 text-emerald-800"
                            : state === "changed"
                              ? "border-amber-200 bg-amber-50 text-amber-800"
                              : "border-border bg-muted text-muted-foreground"
                        }`}
                      >
                        {state === "standard" ? "Standard wording" : state === "changed" ? "Differs from the library" : state === "one-off" ? "One-off wording" : "No longer in the library"}
                      </span>
                    </summary>
                    <div className="flex flex-col gap-3 border-t bg-muted/20 px-4 py-4">
                      {state === "changed" && lib && (
                        <div className="rounded-lg border bg-card px-3 py-2 text-sm">
                          <p className="text-xs font-medium text-muted-foreground">Library wording</p>
                          <p className="mt-1 whitespace-pre-line">{lib.body}</p>
                        </div>
                      )}
                      <ActionForm action={updateContractClause.bind(null, cc.id)} submitLabel="Save for this contract">
                        <Field label="Title">
                          <input name="title" required defaultValue={cc.title} className={inputClass} />
                        </Field>
                        <Field label="Wording in this contract">
                          <textarea name="body" required rows={5} defaultValue={cc.body} className={textareaClass} />
                        </Field>
                      </ActionForm>
                      <div className="flex flex-wrap items-center gap-2">
                        {state === "changed" && (
                          <ActionForm action={resetContractClause.bind(null, cc.id)} submitLabel="Use the library wording" variant="outline" className="flex items-center gap-2">
                            {null}
                          </ActionForm>
                        )}
                        <form action={moveContractClause.bind(null, cc.id, -1)}>
                          <button type="submit" disabled={i === 0} aria-label="Move up" className={buttonVariants({ variant: "outline", size: "sm" })}>
                            <ArrowUp />
                          </button>
                        </form>
                        <form action={moveContractClause.bind(null, cc.id, 1)}>
                          <button type="submit" disabled={i === contractClauses.length - 1} aria-label="Move down" className={buttonVariants({ variant: "outline", size: "sm" })}>
                            <ArrowDown />
                          </button>
                        </form>
                        <ActionForm action={removeContractClause.bind(null, cc.id)} submitLabel="Remove from this contract" variant="outline" className="flex items-center gap-2">
                          {null}
                        </ActionForm>
                      </div>
                    </div>
                  </details>
                </li>
              )
            })}
          </ol>
        ) : (
          <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-4">
            <p className="text-sm text-muted-foreground">
              {library.some((c) => c.include_by_default) ? "No clauses yet." : <>No clauses yet. Set up your standard wording in the <Link href="/clauses" className="underline">clause library</Link>.</>}
            </p>
            {library.some((c) => c.include_by_default) && (
              <ActionForm action={addStandardClauses.bind(null, id)} submitLabel="Add the standard clauses" className="flex items-center gap-2">
                {null}
              </ActionForm>
            )}
          </div>
        )}
        <details className="border-t">
          <summary className="cursor-pointer px-4 py-3 text-xs text-muted-foreground hover:text-foreground">Add a clause</summary>
          <div className="px-4 pb-4">
            <ActionForm action={addClause.bind(null, id)} submitLabel="Add clause" resetOnSuccess>
              <Field label="From the library">
                <select name="clause_id" defaultValue="" className={selectClass}>
                  <option value="">None: write a one-off clause below</option>
                  {notYetIn.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.title}
                    </option>
                  ))}
                </select>
              </Field>
              <div className="flex flex-col gap-2 sm:flex-row">
                <Field label="One-off title">
                  <input name="title" className={inputClass} />
                </Field>
              </div>
              <Field label="One-off wording" hint="Only for this contract. Ask your lawyer to approve it.">
                <textarea name="body" rows={3} className={textareaClass} />
              </Field>
            </ActionForm>
          </div>
        </details>
      </Section>

      <div className="grid gap-6 lg:grid-cols-2">
        <Section title="Add a right" description="Something the club delivers: LED, screens, social posts, programme adverts, hospitality branding.">
          <ActionForm action={addRight.bind(null, id)} submitLabel="Add right" resetOnSuccess>
            <RightFields kind="deliverable" inventory={items} />
          </ActionForm>
          {!items.length && (
            <p className="mt-3 text-xs text-muted-foreground">
              Tip: set up your <Link href="/inventory" className="underline">inventory</Link> to see how much LED and screen time is left to sell.
            </p>
          )}
        </Section>
        <Section title="Add an allocation" description="Tickets, hospitality seats, parking or experiences for the season. The partner requests them from their hub.">
          <ActionForm action={addRight.bind(null, id)} submitLabel="Add allocation" resetOnSuccess>
            <RightFields kind="allocation" inventory={items} />
          </ActionForm>
        </Section>
      </div>

      <details className="rounded-xl border bg-card">
        <summary className="cursor-pointer px-4 py-3 text-sm font-medium text-muted-foreground hover:text-foreground">Edit contract details</summary>
        <div className="flex flex-col gap-6 border-t px-4 py-4">
          <ActionForm action={updateContract.bind(null, id)}>
            <ContractFields c={contract} today={today} currency={workspace.organisation!.currency} />
          </ActionForm>
          <div className="border-t pt-4">
            <p className="text-sm font-medium">Delete this contract</p>
            <p className="mb-2 text-xs text-muted-foreground">
              Removes its rights and anything they created that hasn&apos;t been delivered yet. Delivered items and proof are kept.
            </p>
            <ActionForm action={deleteContract.bind(null, id)} submitLabel="Delete contract" variant="outline">
              <label className="flex items-center gap-2 text-sm">
                <input type="checkbox" name="confirm" /> I understand
              </label>
            </ActionForm>
          </div>
        </div>
      </details>
    </div>
  )
}
