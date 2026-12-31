import type { Metadata } from "next"
import { Suspense } from "react"
import { after } from "next/server"

import { PrintButton } from "@/components/print-button"
import { fmtDate } from "@/lib/format"
import { formatMoney } from "@/lib/money"
import { lineTotal, loadProposal, totals } from "@/lib/proposals"
import { createAdminClient } from "@/lib/supabase/admin"

import { respond } from "./actions"
import { ReplyForms } from "./reply-forms"

export const metadata: Metadata = { title: "Partnership proposal", robots: { index: false, follow: false } }

export default function PublicProposalPage(props: PageProps<"/p/[token]">) {
  return (
    <div className="min-h-svh bg-muted/30 print:bg-white">
      <Suspense fallback={<div className="mx-auto mt-10 h-40 max-w-3xl animate-pulse rounded-xl bg-muted" />}>
        <Content {...props} />
      </Suspense>
      <p className="py-8 text-center text-xs text-muted-foreground print:hidden">Powered by Starko</p>
    </div>
  )
}

async function Content({ params }: PageProps<"/p/[token]">) {
  const { token } = await params
  const loaded = /^[0-9a-f]{64}$/.test(token) ? await loadProposal({ token }) : null
  if (!loaded) {
    return (
      <div className="mx-auto max-w-lg px-4 py-16 text-center">
        <h1 className="text-xl font-semibold">Proposal not available</h1>
        <p className="mt-2 text-sm text-muted-foreground">This link may have been replaced. Ask the club for the latest version.</p>
      </div>
    )
  }
  const { proposal: p, lines, company, club } = loaded
  // Record the first time it's opened, after the page has been sent.
  if (!p.viewed_at && p.status === "sent") {
    after(async () => {
      await createAdminClient().from("proposals").update({ status: "viewed", viewed_at: new Date().toISOString() }).eq("id", p.id).eq("status", "sent")
    })
  }
  const money = (n: number) => formatMoney(n, club.currency)
  const t = totals(lines, p.discount_pct, p.years)
  const expired = !!p.valid_until && p.valid_until < new Date().toISOString().slice(0, 10)
  const answered = p.status === "accepted" || p.status === "declined"

  return (
    <main className="mx-auto flex max-w-3xl flex-col gap-6 px-4 py-8 print:max-w-none print:p-0">
      <div className="flex justify-end print:hidden">
        <PrintButton />
      </div>
      <header className="rounded-xl border bg-card p-6 print:border-0 print:p-0">
        <p className="text-sm text-muted-foreground">
          {club.name} × {company?.name}
        </p>
        <h1 className="mt-1 text-2xl font-semibold tracking-tight">{p.title}</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          {p.years > 1 ? `${p.years}-year partnership` : "One-year partnership"}
          {p.valid_until && ` · valid until ${fmtDate(p.valid_until)} ${p.valid_until.slice(0, 4)}`}
        </p>
        {p.intro && <div className="mt-5 text-sm leading-relaxed whitespace-pre-wrap">{p.intro}</div>}
      </header>

      <section className="rounded-xl border bg-card print:border-0">
        <h2 className="px-6 pt-5 text-sm font-semibold print:px-0">What&apos;s included</h2>
        <table className="mt-3 w-full text-sm">
          <tbody>
            {lines.map((l) => (
              <tr key={l.id} className="border-t">
                <td className="px-6 py-3 print:px-0">
                  <span className="font-medium">
                    {l.quantity > 1 ? `${l.quantity} × ` : ""}
                    {l.description}
                  </span>
                  {l.times > 1 && (
                    <span className="block text-xs text-muted-foreground">
                      {l.times} times{l.unit_label ? `, ${l.unit_label}` : ""}
                    </span>
                  )}
                </td>
                <td className="px-6 py-3 text-right tabular-nums print:px-0">{money(lineTotal(l))}</td>
              </tr>
            ))}
            {t.discount > 0 && (
              <tr className="border-t text-muted-foreground">
                <td className="px-6 py-3 print:px-0">Partnership discount ({Number(p.discount_pct)}%)</td>
                <td className="px-6 py-3 text-right tabular-nums print:px-0">−{money(t.discount)}</td>
              </tr>
            )}
            <tr className="border-t font-semibold">
              <td className="px-6 py-3 print:px-0">Per year</td>
              <td className="px-6 py-3 text-right tabular-nums print:px-0">{money(t.perYear)}</td>
            </tr>
            {p.years > 1 && (
              <tr className="border-t text-muted-foreground">
                <td className="px-6 py-3 print:px-0">Over {p.years} years</td>
                <td className="px-6 py-3 text-right tabular-nums print:px-0">{money(t.total)}</td>
              </tr>
            )}
          </tbody>
        </table>
        <p className="px-6 pb-5 text-xs text-muted-foreground print:px-0">Prices exclude VAT.</p>
      </section>

      <section className="rounded-xl border bg-card p-6 print:hidden">
        {answered ? (
          <p className="text-sm">
            {p.status === "accepted"
              ? `Accepted by ${p.responder_name} on ${fmtDate(p.responded_at!)}. ${club.name} will be in touch with the contract.`
              : `Declined by ${p.responder_name}. Thank you for considering it.`}
          </p>
        ) : expired ? (
          <p className="text-sm">This proposal has expired. Contact {club.name} for an updated one.</p>
        ) : (
          <>
            <h2 className="mb-3 text-sm font-semibold">Your answer</h2>
            <ReplyForms
              accept={respond.bind(null, token, "accept")}
              decline={respond.bind(null, token, "decline")}
              question={respond.bind(null, token, "question")}
              company={company?.name ?? "my company"}
            />
          </>
        )}
      </section>
    </main>
  )
}
