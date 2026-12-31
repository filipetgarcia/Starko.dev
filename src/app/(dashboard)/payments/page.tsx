import type { Metadata } from "next"

import { Empty, PageHeader, Section, Stat } from "@/components/page-header"
import { PaymentList } from "@/components/payment-list"
import { addDays, todayIso } from "@/lib/format"
import { formatMoney } from "@/lib/money"
import { getPayments, paymentState } from "@/lib/payments"
import { seasonOf } from "@/lib/reports"
import { createAdminClient } from "@/lib/supabase/admin"
import { getWorkspace } from "@/lib/workspace"

export const metadata: Metadata = { title: "Payments" }

export default async function PaymentsPage() {
  const workspace = await getWorkspace()
  const org = workspace.organisation!.id
  const currency = workspace.organisation!.currency
  const today = todayIso()
  const season = seasonOf(today)
  const [payments, { data: contracts }] = await Promise.all([
    getPayments(org),
    supabase(org),
  ])
  const money = (n: number) => formatMoney(n, currency)
  const sum = (xs: { amount: number }[]) => xs.reduce((n, p) => n + Number(p.amount), 0)
  const overdue = payments.filter((p) => paymentState(p, today) === "overdue")
  const soon = payments.filter((p) => paymentState(p, today) === "due_soon")
  const paidSeason = payments.filter((p) => p.status === "paid" && (p.paid_at ?? "") >= season.from)
  const dueSeason = payments.filter((p) => p.due_date >= season.from && p.due_date <= season.to)
  const later = payments.filter((p) => p.status !== "paid" && p.due_date > addDays(today, 30))
  const withoutSchedule = (contracts ?? []).filter((c) => !payments.some((p) => p.contract_id === c.id))

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Payments"
        description="What each partner owes and when, from each contract's payment schedule. Mark invoices and payments here; overdue ones go into the morning email and the partner's health score."
      />
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Stat label="Overdue" value={money(sum(overdue))} detail={overdue.length ? (overdue.length === 1 ? "1 payment" : `${overdue.length} payments`) : "Nothing late"} />
        <Stat label="Due in 30 days" value={money(sum(soon))} detail={soon.length === 1 ? "1 payment" : `${soon.length} payments`} />
        <Stat label="Received this season" value={money(sum(paidSeason))} detail={`of ${money(sum(dueSeason))} due in ${season.label}`} />
        <Stat label="Contracts without a schedule" value={withoutSchedule.length} detail={withoutSchedule.length ? withoutSchedule.slice(0, 2).map((c) => (c.partners as unknown as { name: string }).name).join(", ") : "All set up"} />
      </div>

      {overdue.length > 0 && (
        <Section title="Overdue" flush>
          <PaymentList payments={overdue} currency={currency} showPartner today={today} />
        </Section>
      )}
      <Section title="Due in the next 30 days" flush>
        {soon.length ? <PaymentList payments={soon} currency={currency} showPartner today={today} /> : <Empty>Nothing due in the next 30 days.</Empty>}
      </Section>
      <Section title="Later" flush>
        {later.length ? <PaymentList payments={later} currency={currency} showPartner today={today} /> : <Empty>Nothing scheduled. Set up a schedule on each contract.</Empty>}
      </Section>
      {paidSeason.length > 0 && (
        <Section title="Paid this season" flush>
          <PaymentList payments={paidSeason.reverse()} currency={currency} showPartner today={today} />
        </Section>
      )}
    </div>
  )
}

function supabase(org: string) {
  return createAdminClient().from("contracts").select("id, title, partners(name)").eq("organisation_id", org).eq("status", "active")
}
