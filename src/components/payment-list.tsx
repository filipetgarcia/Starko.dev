import Link from "next/link"
import { X } from "lucide-react"

import { ActionForm } from "@/components/action-form"
import { inputClass } from "@/components/page-header"
import { fmtDate } from "@/lib/format"
import { formatMoney } from "@/lib/money"
import { PAYMENT_LABELS, paymentState, type Payment } from "@/lib/payments"

import { deletePayment, setPaymentStatus } from "@/app/(dashboard)/payments/actions"

const STATE_STYLE = {
  paid: "border-emerald-200 bg-emerald-50 text-emerald-800",
  overdue: "border-red-200 bg-red-50 text-red-800",
  due_soon: "border-amber-200 bg-amber-50 text-amber-800",
  later: "border-border bg-muted text-muted-foreground",
}

type Row = Payment & { partners?: { name: string } | null; contracts?: { title: string } | null }

export function PaymentList({ payments, currency, showPartner = false, today }: { payments: Row[]; currency: string; showPartner?: boolean; today: string }) {
  return (
    <ul className="divide-y">
      {payments.map((p) => {
        const state = paymentState(p, today)
        return (
          <li key={p.id}>
            <details>
              <summary className="flex cursor-pointer items-center gap-3 px-4 py-2.5 text-sm hover:bg-muted/50">
                <span className="w-24 shrink-0 tabular-nums text-muted-foreground">
                  {fmtDate(p.due_date)} {p.due_date.slice(2, 4)}
                </span>
                <span className="min-w-0 flex-1 truncate">
                  {showPartner ? (
                    <>
                      {p.partners?.name}
                      <span className="text-muted-foreground"> · {p.contracts?.title}</span>
                    </>
                  ) : (
                    <span className="text-muted-foreground">{p.note ?? (p.invoice_ref ? `Invoice ${p.invoice_ref}` : "")}</span>
                  )}
                </span>
                <span className="tabular-nums">{formatMoney(Number(p.amount), currency)}</span>
                <span className={`w-24 shrink-0 rounded border px-1.5 py-0.5 text-center text-[11px] font-medium ${STATE_STYLE[state]}`}>
                  {state === "overdue" ? `${p.status === "invoiced" ? "Unpaid" : "To invoice"}, late` : state === "paid" ? "Paid" : PAYMENT_LABELS[p.status]}
                </span>
              </summary>
              <div className="flex flex-col gap-3 border-t bg-muted/20 px-4 py-3 text-sm">
                <p className="text-xs text-muted-foreground">
                  {showPartner && (
                    <Link href={`/contracts/${p.contract_id}`} className="mr-2 underline">
                      Open contract
                    </Link>
                  )}
                  {p.invoice_ref && `Invoice ${p.invoice_ref}. `}
                  {p.invoiced_at && `Invoiced ${fmtDate(p.invoiced_at)}. `}
                  {p.paid_at && `Paid ${fmtDate(p.paid_at)}.`}
                </p>
                <div className="flex flex-wrap items-end gap-3">
                  {p.status !== "paid" && (
                    <ActionForm action={setPaymentStatus.bind(null, p.id, "invoiced")} submitLabel={p.status === "invoiced" ? "Update invoice" : "Mark invoiced"} variant="outline" className="flex flex-wrap items-center gap-2">
                      <input name="invoice_ref" defaultValue={p.invoice_ref ?? ""} placeholder="Invoice number" aria-label="Invoice number" className={`${inputClass} w-36`} />
                    </ActionForm>
                  )}
                  {p.status !== "paid" ? (
                    <ActionForm action={setPaymentStatus.bind(null, p.id, "paid")} submitLabel="Mark paid" className="flex flex-wrap items-center gap-2">
                      <input name="date" type="date" defaultValue={today} aria-label="Date paid" className={`${inputClass} w-40`} />
                    </ActionForm>
                  ) : (
                    <ActionForm action={setPaymentStatus.bind(null, p.id, "invoiced")} submitLabel="Undo paid" variant="outline" className="flex items-center gap-2">
                      {null}
                    </ActionForm>
                  )}
                  {p.status === "planned" && (
                    <form action={deletePayment.bind(null, p.id)}>
                      <button type="submit" className="flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground">
                        <X className="size-3" /> Remove
                      </button>
                    </form>
                  )}
                </div>
              </div>
            </details>
          </li>
        )
      })}
    </ul>
  )
}
