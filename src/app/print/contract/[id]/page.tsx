import type { Metadata } from "next"
import { Suspense } from "react"
import { notFound, redirect } from "next/navigation"

import { PrintButton } from "@/components/print-button"
import { fillClause } from "@/lib/clauses"
import { describeRight, PLACEMENT_LABELS, RIGHT_COLUMNS, type Right } from "@/lib/contracts"
import { fmtDate } from "@/lib/format"
import { formatMoney } from "@/lib/money"
import { createAdminClient } from "@/lib/supabase/admin"
import { getWorkspace } from "@/lib/workspace"

export const metadata: Metadata = { title: "Contract", robots: { index: false, follow: false } }

const longDate = (iso: string) => `${fmtDate(iso)} ${iso.slice(0, 4)}`

export default function PrintContractPage(props: PageProps<"/print/contract/[id]">) {
  return (
    <Suspense fallback={<div className="p-8 text-sm text-muted-foreground">Loading…</div>}>
      <Content {...props} />
    </Suspense>
  )
}

async function Content({ params }: PageProps<"/print/contract/[id]">) {
  const workspace = await getWorkspace()
  if (!workspace.signedIn) redirect("/login")
  if (!workspace.organisation) notFound()
  const { id } = await params
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound()
  const org = workspace.organisation.id
  const currency = workspace.organisation.currency
  const supabase = createAdminClient()
  const { data: c } = await supabase
    .from("contracts")
    .select("id, title, starts_on, ends_on, annual_value, status, signed_on, category_exclusive, partners(name, category, contact_name)")
    .eq("id", id)
    .eq("organisation_id", org)
    .maybeSingle()
  if (!c) notFound()
  const [{ data: rights }, { data: clauses }, { data: payments }] = await Promise.all([
    supabase.from("contract_rights").select(RIGHT_COLUMNS).eq("contract_id", id).order("position"),
    supabase.from("contract_clauses").select("id, title, body").eq("contract_id", id).order("position").order("created_at"),
    supabase.from("contract_payments").select("due_date, amount, note").eq("contract_id", id).order("due_date"),
  ])
  const partner = c.partners as unknown as { name: string; category: string | null; contact_name: string | null }
  const club = workspace.organisation.name
  const fee = c.annual_value !== null ? formatMoney(Number(c.annual_value), currency) : null
  const fill = { partner: partner.name, club, start: longDate(c.starts_on), end: longDate(c.ends_on), fee: fee ?? "the agreed fee" }
  const list = (rights ?? []) as Right[]
  const deliverables = list.filter((r) => r.kind === "deliverable")
  const allocations = list.filter((r) => r.kind === "allocation")

  return (
    <div className="mx-auto max-w-3xl bg-white p-10 font-serif text-[13px] leading-relaxed text-black print:max-w-none print:p-0">
      <div className="mb-6 flex justify-end gap-2 font-sans print:hidden">
        {c.status === "draft" && <span className="self-center text-xs text-amber-700">Draft: check every section before sending</span>}
        <PrintButton />
      </div>

      <h1 className="text-xl font-bold">{c.title}</h1>
      <p className="mt-1">
        Partnership agreement between <strong>{club}</strong> (“the Club”) and <strong>{partner.name}</strong> (“the Partner”).
      </p>

      <h2 className="mt-6 text-sm font-bold">1. Term and fee</h2>
      <p>
        This agreement runs from {longDate(c.starts_on)} to {longDate(c.ends_on)}.
        {fee && ` The Partner pays the Club ${fee} a year, plus any applicable taxes.`}
        {c.category_exclusive && partner.category && ` The Partner is the Club's exclusive partner in the ${partner.category.toLowerCase()} category for the term.`}
      </p>
      {(payments ?? []).length > 0 && (
        <table className="mt-2 w-full border-collapse">
          <thead>
            <tr className="border-b border-black text-left">
              <th className="py-1 font-semibold">Payment due</th>
              <th className="py-1 font-semibold">Amount</th>
              <th className="py-1 font-semibold">Note</th>
            </tr>
          </thead>
          <tbody>
            {payments!.map((p, i) => (
              <tr key={i} className="border-b border-neutral-300">
                <td className="py-1">{longDate(p.due_date)}</td>
                <td className="py-1">{formatMoney(Number(p.amount), currency)}</td>
                <td className="py-1">{p.note ?? ""}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}

      <h2 className="mt-6 text-sm font-bold">2. Rights</h2>
      {deliverables.length > 0 && (
        <>
          <p>The Club will deliver:</p>
          <ul className="ml-5 list-disc">
            {deliverables.map((r) => (
              <li key={r.id}>
                {r.title}: {describeRight(r).toLowerCase()}
                {r.placement && r.placement !== "other" ? ` (${PLACEMENT_LABELS[r.placement]})` : ""}
                {r.units && r.units > 1 ? `, ${r.units} at a time` : ""}
              </li>
            ))}
          </ul>
        </>
      )}
      {allocations.length > 0 && (
        <>
          <p className="mt-2">The Partner receives, for each season of the term:</p>
          <ul className="ml-5 list-disc">
            {allocations.map((r) => (
              <li key={r.id}>
                {r.quantity} × {r.title}
              </li>
            ))}
          </ul>
        </>
      )}
      {!list.length && <p>[No rights entered yet]</p>}

      {(clauses ?? []).map((cl, i) => (
        <section key={cl.id}>
          <h2 className="mt-6 text-sm font-bold">
            {i + 3}. {cl.title}
          </h2>
          <p className="whitespace-pre-line">{fillClause(cl.body, fill)}</p>
        </section>
      ))}

      <div className="mt-12 grid grid-cols-2 gap-10 break-inside-avoid">
        {[club, partner.name].map((who) => (
          <div key={who}>
            <p className="font-semibold">Signed for {who}</p>
            <p className="mt-10 border-t border-black pt-1">Signature</p>
            <p className="mt-6 border-t border-black pt-1">Name and role</p>
            <p className="mt-6 border-t border-black pt-1">Date</p>
          </div>
        ))}
      </div>
      {c.signed_on && <p className="mt-6 font-sans text-xs text-neutral-500">Marked as signed in Starko on {longDate(c.signed_on)}.</p>}
    </div>
  )
}
