// Payment schedules: when each partner pays, and whether they have.

import { addDays, todayIso } from "@/lib/format"
import { createAdminClient } from "@/lib/supabase/admin"

export type PaymentStatus = "planned" | "invoiced" | "paid"
export const PAYMENT_LABELS: Record<PaymentStatus, string> = { planned: "To invoice", invoiced: "Invoiced", paid: "Paid" }

export type Payment = {
  id: string
  contract_id: string
  partner_id: string
  due_date: string
  amount: number
  status: PaymentStatus
  invoice_ref: string | null
  invoiced_at: string | null
  paid_at: string | null
  note: string | null
}
export const PAYMENT_COLUMNS = "id, contract_id, partner_id, due_date, amount, status, invoice_ref, invoiced_at, paid_at, note"

export const FREQUENCIES = {
  annual: { label: "Once a year", months: 12 },
  half: { label: "Twice a year", months: 6 },
  quarter: { label: "Every quarter", months: 3 },
  month: { label: "Every month", months: 1 },
  once: { label: "One payment", months: 0 },
} as const
export type Frequency = keyof typeof FREQUENCIES

function addMonths(iso: string, months: number) {
  const [y, m, d] = iso.split("-").map(Number)
  const date = new Date(Date.UTC(y, m - 1 + months, 1))
  const last = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 0)).getUTCDate()
  date.setUTCDate(Math.min(d, last))
  return date.toISOString().slice(0, 10)
}

// Instalments across the contract: the yearly value split by frequency, the last one trimmed so the total is exact.
export function buildSchedule(contract: { starts_on: string; ends_on: string; annual_value: number }, frequency: Frequency, firstDue: string) {
  const years = Math.max(1, Math.round(((new Date(contract.ends_on).getTime() - new Date(contract.starts_on).getTime()) / 86_400_000 + 1) / 365))
  const total = Math.round(contract.annual_value * years * 100) / 100
  const step = FREQUENCIES[frequency].months
  if (step === 0) return [{ due_date: firstDue, amount: total }]
  const dates: string[] = []
  // Each date counts from the first, so a schedule from the 31st doesn't drift to the 30th after a short month.
  for (let i = 0, d = firstDue; d <= contract.ends_on && dates.length < 240; i++, d = addMonths(firstDue, step * i)) dates.push(d)
  if (!dates.length) dates.push(firstDue)
  const each = Math.floor((total / dates.length) * 100) / 100
  return dates.map((due_date, i) => ({ due_date, amount: i === dates.length - 1 ? Math.round((total - each * (dates.length - 1)) * 100) / 100 : each }))
}

export function paymentState(p: Pick<Payment, "status" | "due_date">, today = todayIso()) {
  if (p.status === "paid") return "paid" as const
  if (p.due_date < today) return "overdue" as const
  if (p.due_date <= addDays(today, 30)) return "due_soon" as const
  return "later" as const
}

export async function getPayments(org: string, filter: { contractId?: string; partnerId?: string } = {}) {
  let q = createAdminClient().from("contract_payments").select(`${PAYMENT_COLUMNS}, partners(name), contracts(title)`).eq("organisation_id", org).order("due_date")
  if (filter.contractId) q = q.eq("contract_id", filter.contractId)
  if (filter.partnerId) q = q.eq("partner_id", filter.partnerId)
  const { data } = await q
  return (data ?? []) as unknown as (Payment & { partners: { name: string } | null; contracts: { title: string } | null })[]
}
