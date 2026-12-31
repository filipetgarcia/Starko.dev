import type { Metadata } from "next"
import Link from "next/link"
import { notFound } from "next/navigation"
import { ArrowLeft } from "lucide-react"

import { ActionForm, Field } from "@/components/action-form"
import { ContractFields, RightFields } from "@/components/contract-fields"
import { Empty, inputClass, PageHeader, Section, selectClass, Stat } from "@/components/page-header"
import { Badge } from "@/components/ui/badge"
import { describeRight, PLACEMENT_LABELS, RIGHT_COLUMNS, type Right } from "@/lib/contracts"
import { fmtDate, todayIso } from "@/lib/format"
import { formatMoney } from "@/lib/money"
import { PaymentList } from "@/components/payment-list"
import { FREQUENCIES, getPayments } from "@/lib/payments"
import { createAdminClient } from "@/lib/supabase/admin"
import { addPayment, generateSchedule } from "../../payments/actions"
import { getWorkspace } from "@/lib/workspace"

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
    .select("id, title, starts_on, ends_on, annual_value, status, notes, track_from, partner_id, partners(name)")
    .eq("id", id)
    .eq("organisation_id", org)
    .maybeSingle()
  if (!contract) notFound()

  const [{ data: rightsData }, { data: inventory }, payments] = await Promise.all([
    supabase.from("contract_rights").select(RIGHT_COLUMNS).eq("contract_id", id).order("position"),
    supabase.from("inventory_items").select("id, name, unit").eq("organisation_id", org).order("name"),
    getPayments(org, { contractId: id }),
  ])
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
  const partnerName = (contract.partners as unknown as { name: string }).name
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
            {contract.status === "active" && (
              <ActionForm action={syncNow.bind(null, id)} submitLabel="Bring up to date" variant="outline" className="flex items-center gap-2">
                {null}
              </ActionForm>
            )}
          </>
        }
      />

      {contract.status === "draft" && (
        <p className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          This is a draft, so no deliverables are created yet. Set it to Active once it&apos;s signed.
        </p>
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
                          {item && ` · uses ${r.units ?? 1} ${item.unit} of ${item.name}`}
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
