"use server"

import { revalidatePath } from "next/cache"

import type { FormState } from "@/components/action-form"
import { logActivity } from "@/lib/activity"
import { fmtDate, todayIso } from "@/lib/format"
import { isoDate, optStr, str } from "@/lib/form-values"
import { formatMoney, parseMoney } from "@/lib/money"
import { buildSchedule, FREQUENCIES, type Frequency } from "@/lib/payments"
import { createAdminClient } from "@/lib/supabase/admin"
import { getActionWorkspace } from "@/lib/workspace"

async function ctx() {
  const w = await getActionWorkspace()
  return { org: w.organisation!.id, who: w.displayName, currency: w.organisation!.currency }
}

function refresh(contractId?: string, partnerId?: string) {
  revalidatePath("/payments")
  revalidatePath("/overview")
  if (contractId) revalidatePath(`/contracts/${contractId}`)
  if (partnerId) revalidatePath(`/partners/${partnerId}`)
}

export async function generateSchedule(contractId: string, _prev: FormState, fd: FormData): Promise<FormState> {
  const { org, who, currency } = await ctx()
  const supabase = createAdminClient()
  const { data: c } = await supabase
    .from("contracts")
    .select("id, partner_id, title, starts_on, ends_on, annual_value")
    .eq("id", contractId)
    .eq("organisation_id", org)
    .maybeSingle()
  if (!c) return { ok: false, message: "That contract no longer exists." }
  if (c.annual_value == null) return { ok: false, message: "Add the contract's yearly value first." }
  const freq = str(fd, "frequency", 10) as Frequency
  if (!(freq in FREQUENCIES)) return { ok: false, message: "Choose how often they pay." }
  const first = isoDate(fd, "first_due") ?? c.starts_on
  const { data: existing } = await supabase.from("contract_payments").select("id, status").eq("contract_id", contractId)
  if ((existing ?? []).some((p) => p.status !== "planned")) return { ok: false, message: "Some payments are already invoiced or paid. Edit them one by one instead." }
  if (existing?.length) await supabase.from("contract_payments").delete().eq("contract_id", contractId)
  const rows = buildSchedule({ starts_on: c.starts_on, ends_on: c.ends_on, annual_value: Number(c.annual_value) }, freq, first)
  const { error } = await supabase
    .from("contract_payments")
    .insert(rows.map((r) => ({ ...r, organisation_id: org, contract_id: c.id, partner_id: c.partner_id })))
  if (error) return { ok: false, message: "Couldn't create the schedule. Try again." }
  const total = rows.reduce((n, r) => n + r.amount, 0)
  await logActivity({ org, actor: who, action: "payment.schedule", entity: "payment", entityId: c.id, partnerId: c.partner_id, summary: `Set ${rows.length} payments for ${c.title} (${formatMoney(total, currency)} in total)` })
  refresh(c.id, c.partner_id)
  return { ok: true, message: `${rows.length} ${rows.length === 1 ? "payment" : "payments"} added, ${formatMoney(total, currency)} in total.` }
}

export async function addPayment(contractId: string, _prev: FormState, fd: FormData): Promise<FormState> {
  const { org, who, currency } = await ctx()
  const supabase = createAdminClient()
  const { data: c } = await supabase.from("contracts").select("id, partner_id, title").eq("id", contractId).eq("organisation_id", org).maybeSingle()
  if (!c) return { ok: false, message: "That contract no longer exists." }
  const due = isoDate(fd, "due_date")
  const amount = parseMoney(str(fd, "amount", 30))
  if (!due || amount === null || !Number.isFinite(amount)) return { ok: false, message: "Add a due date and an amount." }
  await supabase.from("contract_payments").insert({ organisation_id: org, contract_id: c.id, partner_id: c.partner_id, due_date: due, amount, note: optStr(fd, "note", 200) })
  await logActivity({ org, actor: who, action: "payment.added", entity: "payment", entityId: c.id, partnerId: c.partner_id, summary: `Added a ${formatMoney(amount, currency)} payment due ${fmtDate(due)} ${due.slice(0, 4)} to ${c.title}` })
  refresh(c.id, c.partner_id)
  return { ok: true, message: "Added." }
}

export async function setPaymentStatus(paymentId: string, status: "planned" | "invoiced" | "paid", _prev: FormState, fd: FormData): Promise<FormState> {
  const { org, who, currency } = await ctx()
  const supabase = createAdminClient()
  const { data: p } = await supabase
    .from("contract_payments")
    .select("id, contract_id, partner_id, amount, due_date, invoice_ref, partners(name)")
    .eq("id", paymentId)
    .eq("organisation_id", org)
    .maybeSingle()
  if (!p) return { ok: false, message: "That payment no longer exists." }
  const today = todayIso()
  const ref = optStr(fd, "invoice_ref", 60) ?? p.invoice_ref
  await supabase
    .from("contract_payments")
    .update({
      status,
      invoice_ref: ref,
      invoiced_at: status === "planned" ? null : status === "invoiced" ? (isoDate(fd, "date") ?? today) : undefined,
      paid_at: status === "paid" ? (isoDate(fd, "date") ?? today) : null,
    })
    .eq("id", paymentId)
  const name = (p.partners as unknown as { name: string } | null)?.name ?? "Partner"
  await logActivity({
    org,
    actor: who,
    action: `payment.${status}`,
    entity: "payment",
    entityId: p.id,
    partnerId: p.partner_id,
    summary: `${status === "paid" ? "Marked paid" : status === "invoiced" ? "Marked invoiced" : "Reset"}: ${name}, ${formatMoney(Number(p.amount), currency)} due ${fmtDate(p.due_date)} ${p.due_date.slice(0, 4)}${ref ? ` (${ref})` : ""}`,
  })
  refresh(p.contract_id, p.partner_id)
  return { ok: true, message: status === "paid" ? "Marked as paid." : status === "invoiced" ? "Marked as invoiced." : "Reset." }
}

export async function deletePayment(paymentId: string) {
  const { org, who } = await ctx()
  const { data } = await createAdminClient().from("contract_payments").delete().eq("id", paymentId).eq("organisation_id", org).select("contract_id, partner_id, due_date").maybeSingle()
  if (data) await logActivity({ org, actor: who, action: "payment.deleted", entity: "payment", entityId: paymentId, partnerId: data.partner_id, summary: `Removed the payment due ${fmtDate(data.due_date)} ${data.due_date.slice(0, 4)}` })
  refresh(data?.contract_id, data?.partner_id)
}
