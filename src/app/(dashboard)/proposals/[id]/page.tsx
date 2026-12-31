import type { Metadata } from "next"
import Link from "next/link"
import { headers } from "next/headers"
import { notFound } from "next/navigation"
import { ExternalLink, Sparkles, X } from "lucide-react"

import { ActionForm, Field } from "@/components/action-form"
import { CopyLinkButton } from "@/components/copy-link-button"
import { PageHeader, Section, Stat, inputClass, selectClass, textareaClass } from "@/components/page-header"
import { Button, buttonVariants } from "@/components/ui/button"
import { fmtDate, fmtDateTime, todayIso } from "@/lib/format"
import { currencySymbol, formatMoney } from "@/lib/money"
import { STATUS_LABELS, STATUS_STYLE, lineTotal, loadProposal, totals } from "@/lib/proposals"
import { seasonOf } from "@/lib/reports"
import { createAdminClient } from "@/lib/supabase/admin"
import { getRates } from "@/lib/valuation"
import { dealCategory, findClashes } from "@/lib/exclusivity"
import { freeOf, getInventoryPicture, unitLabel } from "@/lib/inventory"
import { getWorkspace } from "@/lib/workspace"

import { addLine, deleteProposal, draftContract, markSent, redraftIntro, removeLine, updateLine, updateProposal } from "../actions"

export const metadata: Metadata = { title: "Proposal" }

const BENEFITS: [string, string][] = [
  ["tickets", "Match tickets"],
  ["hospitality", "Hospitality places or box"],
  ["parking", "Parking passes"],
  ["experience", "Experiences (player visits, etc.)"],
]

export default async function ProposalPage({ params }: PageProps<"/proposals/[id]">) {
  const { id } = await params
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound()
  const workspace = await getWorkspace()
  const org = workspace.organisation!.id
  const loaded = await loadProposal({ org, id })
  if (!loaded) notFound()
  const { proposal: p, lines, deal, company, club } = loaded
  const supabase = createAdminClient()
  const season = seasonOf(todayIso())
  const [{ data: items }, { count: homeMatches }, rates] = await Promise.all([
    supabase.from("inventory_items").select("id, name, rate, placement").eq("organisation_id", org).order("name"),
    supabase
      .from("fixtures")
      .select("id", { count: "exact", head: true })
      .eq("organisation_id", org)
      .eq("is_home", true)
      .gte("kickoff", `${season.from}T00:00:00Z`)
      .lte("kickoff", `${season.to}T23:59:59Z`),
    getRates(org),
  ])
  const [picture, clashes, contract] = await Promise.all([
    getInventoryPicture(org, { excludeProposalId: p.id }),
    findClashes(org, dealCategory(deal), deal?.partner_id),
    p.contract_id
      ? supabase.from("contracts").select("id, status, title").eq("id", p.contract_id).maybeSingle().then((r) => r.data)
      : Promise.resolve(null),
  ])
  const pics = new Map(picture.items.map((i) => [i.id, i]))
  // Per line: how much of that inventory is free once what's sold and pencilled in elsewhere is counted.
  const shortOf = (l: { inventory_item_id: string | null; quantity: number }) => {
    const pic = l.inventory_item_id ? pics.get(l.inventory_item_id) : undefined
    if (!pic) return null
    const free = freeOf(pic)
    return l.quantity > free ? { free: Math.max(0, free), unit: pic.unit, holds: pic.holds.length } : null
  }
  const money = (n: number) => formatMoney(n, club.currency)
  const t = totals(lines, p.discount_pct, p.years)
  const host = (await headers()).get("host")
  const site = process.env.NEXT_PUBLIC_SITE_URL?.replace(/\/$/, "") || (host ? `https://${host}` : "")
  const path = `/p/${p.token}`
  const editable = p.status !== "accepted"
  const subject = `${club.name} partnership proposal for ${company?.name ?? "you"}`
  const mailto = company?.contact_email
    ? `mailto:${company.contact_email}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(
        `Hi ${company.contact_name?.split(" ")[0] ?? ""},\n\nHere is our proposal: ${site}${path}\n\nYou can accept it online or send me a question from the same page.\n\nBest wishes,\n${workspace.displayName}`
      )}`
    : null
  const defaultTimes = homeMatches || 23

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        eyebrow={
          <Link href={`/pipeline/${p.deal_id}`} className="hover:underline">
            {company?.name ?? "Deal"} · {deal?.title}
          </Link>
        }
        title={p.title}
        description={
          <span className="flex flex-wrap items-center gap-2">
            <span className={`rounded border px-1.5 py-0.5 text-[11px] font-medium ${STATUS_STYLE[p.status]}`}>{STATUS_LABELS[p.status]}</span>
            {p.sent_at && <span>Sent {fmtDateTime(p.sent_at)}</span>}
            {p.viewed_at && <span>· Opened {fmtDateTime(p.viewed_at)}</span>}
            {p.responded_at && (
              <span>
                · {p.status === "accepted" ? "Accepted" : "Declined"} by {p.responder_name} on {fmtDate(p.responded_at)}
              </span>
            )}
          </span>
        }
        actions={
          <Link href={path} target="_blank" className={buttonVariants({ variant: "outline", size: "sm" })}>
            <ExternalLink /> Preview as {company?.name ?? "the prospect"}
          </Link>
        }
      />

      {p.response_note && (
        <p className="rounded-lg border bg-muted/40 px-3 py-2 text-sm">
          <span className="font-medium">{p.responder_name}:</span> {p.response_note}
        </p>
      )}

      {clashes.map((c) => (
        <p key={c.contractId} className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-900">
          <span className="font-medium">Category clash:</span> {c.partner} is your exclusive {c.category.toLowerCase()} partner until {fmtDate(c.endsOn)}{" "}
          (<Link href={`/contracts/${c.contractId}`} className="underline">{c.contractTitle}</Link>). Check their contract before selling to {company?.name ?? "this company"}.
        </p>
      ))}

      <div className="grid gap-3 sm:grid-cols-3">
        <Stat label="Per year" value={money(t.perYear)} detail={t.discount ? `${money(t.list)} less ${Number(p.discount_pct)}% (${money(t.discount)})` : "No discount"} />
        <Stat label={`Total over ${p.years} ${p.years === 1 ? "year" : "years"}`} value={money(t.total)} />
        <Stat label="Valid until" value={p.valid_until ? fmtDate(p.valid_until) : "–"} detail={p.valid_until && p.valid_until < todayIso() ? "Expired" : undefined} />
      </div>

      <Section
        title="Package"
        description={`Prices come from your inventory rates and rate card. ${defaultTimes} home matches this season.`}
        flush
      >
        {lines.length > 0 && (
          <ul className="divide-y">
            {lines.map((l) => (
              <li key={l.id}>
                <details>
                  <summary className="flex cursor-pointer items-center gap-3 px-4 py-3 text-sm hover:bg-muted/50">
                    <span className="min-w-0 flex-1">
                      <span className="font-medium">
                        {l.quantity > 1 ? `${l.quantity} × ` : ""}
                        {l.description}
                      </span>
                      <span className="block text-xs text-muted-foreground">
                        {l.times > 1 ? `${l.times} times ${l.unit_label ? `(${l.unit_label})` : ""} · ` : ""}
                        {money(Number(l.unit_price))} each
                      </span>
                      {!p.contract_id && shortOf(l) && (
                        <span className="mt-0.5 block text-xs font-medium text-amber-700">
                          Only {shortOf(l)!.free} {unitLabel(shortOf(l)!.free, shortOf(l)!.unit)} free a match after what&apos;s sold
                          {shortOf(l)!.holds ? " and pencilled in for other proposals" : ""}. See Inventory.
                        </span>
                      )}
                    </span>
                    <span className="tabular-nums">{money(lineTotal(l))}</span>
                    {editable && (
                      <form action={removeLine.bind(null, l.id)}>
                        <button type="submit" aria-label={`Remove ${l.description}`} className="rounded p-1 text-muted-foreground hover:bg-muted hover:text-foreground">
                          <X className="size-3.5" />
                        </button>
                      </form>
                    )}
                  </summary>
                  {editable && (
                    <div className="border-t bg-muted/20 px-4 py-3">
                      <ActionForm action={updateLine.bind(null, l.id)}>
                        <div className="grid gap-2 sm:grid-cols-[2fr_80px_80px_1fr_120px]">
                          <input name="description" defaultValue={l.description} aria-label="Description" className={inputClass} />
                          <input name="quantity" type="number" min={1} defaultValue={l.quantity} aria-label="Quantity" className={inputClass} />
                          <input name="times" type="number" min={1} defaultValue={l.times} aria-label="Times" className={inputClass} />
                          <input name="unit_label" defaultValue={l.unit_label ?? ""} placeholder="per home match" aria-label="Times label" className={inputClass} />
                          <input name="unit_price" inputMode="decimal" defaultValue={Number(l.unit_price)} aria-label="Price each" className={inputClass} />
                        </div>
                      </ActionForm>
                    </div>
                  )}
                </details>
              </li>
            ))}
          </ul>
        )}
        {editable && (
          <div className={lines.length ? "border-t px-4 py-4" : "px-4 py-4"}>
            <ActionForm action={addLine.bind(null, p.id)} submitLabel="Add to package" resetOnSuccess>
              <div className="grid gap-2 sm:grid-cols-2">
                <Field label="From your inventory">
                  <select name="inventory_item_id" defaultValue="" className={selectClass}>
                    <option value="">None: a benefit or custom item</option>
                    {(items ?? []).map((i) => (
                      <option key={i.id} value={i.id}>
                        {i.name}
                        {i.rate != null ? ` · ${money(Number(i.rate))}` : rates.get(`placement:${i.placement ?? "other"}`) != null ? ` · ${money(rates.get(`placement:${i.placement ?? "other"}`)!)}` : ""}
                      </option>
                    ))}
                  </select>
                </Field>
                <Field label="Or a benefit">
                  <select name="benefit" defaultValue="" className={selectClass}>
                    <option value="">None</option>
                    {BENEFITS.map(([k, label]) => (
                      <option key={k} value={k}>
                        {label}
                        {rates.get(`allocation:${k}`) != null ? ` · ${money(rates.get(`allocation:${k}`)!)} each` : ""}
                      </option>
                    ))}
                  </select>
                </Field>
              </div>
              <div className="grid gap-2 sm:grid-cols-[2fr_90px_90px_140px]">
                <Field label="Description" hint="Leave empty to use the inventory name">
                  <input name="description" placeholder="e.g. Hospitality box for 12" className={inputClass} />
                </Field>
                <Field label="Quantity">
                  <input name="quantity" type="number" min={1} defaultValue={1} className={inputClass} />
                </Field>
                <Field label="Times">
                  <input name="times" type="number" min={1} defaultValue={defaultTimes} className={inputClass} />
                </Field>
                <Field label={`Price each (${currencySymbol(club.currency)})`} hint="Empty = rate card">
                  <input name="unit_price" inputMode="decimal" className={inputClass} />
                </Field>
              </div>
            </ActionForm>
          </div>
        )}
      </Section>

      <Section
        title="Details and message"
        actions={
          editable ? (
            <form action={redraftIntro.bind(null, p.id)}>
              <Button type="submit" size="sm" variant="outline">
                <Sparkles /> {p.intro ? "Redraft message" : "Draft message"}
              </Button>
            </form>
          ) : undefined
        }
      >
        <ActionForm action={updateProposal.bind(null, p.id)}>
          <fieldset disabled={!editable} className="contents">
            <Field label="Title">
              <input name="title" required defaultValue={p.title} className={inputClass} />
            </Field>
            <div className="grid gap-2 sm:grid-cols-3">
              <Field label="Years">
                <input name="years" type="number" min={1} max={10} defaultValue={p.years} className={inputClass} />
              </Field>
              <Field label="Discount (%)">
                <input name="discount_pct" inputMode="decimal" defaultValue={Number(p.discount_pct)} className={inputClass} />
              </Field>
              <Field label="Valid until">
                <input name="valid_until" type="date" defaultValue={p.valid_until ?? ""} className={inputClass} />
              </Field>
            </div>
            <Field label="Opening message" hint="Shown at the top of the proposal">
              <textarea name="intro" rows={9} defaultValue={p.intro ?? ""} className={textareaClass} />
            </Field>
          </fieldset>
        </ActionForm>
      </Section>

      <Section title="Send it" description="The link works without a login. They can accept, decline or ask a question, and you'll see it on the deal.">
        <div className="flex flex-col gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <CopyLinkButton path={path} />
            <span className="text-xs text-muted-foreground">Copies the proposal link to paste into an email or message.</span>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {mailto && (
              <a href={mailto} className={buttonVariants({ size: "sm", variant: "outline" })}>
                Email it to {company?.contact_name ?? company?.contact_email}
              </a>
            )}
            {p.status === "draft" && (
              <form action={markSent.bind(null, p.id)}>
                <Button type="submit" size="sm" disabled={!lines.length}>
                  Mark as sent
                </Button>
              </form>
            )}
          </div>
          {!lines.length && <p className="text-xs text-muted-foreground">Add something to the package first.</p>}
        </div>
      </Section>

      <Section
        title="Contract"
        description="Turn the package into a draft contract: the rights, the yearly fee and your standard clauses. Deliverables are only created once it's signed."
      >
        {contract ? (
          <p className="text-sm">
            <Link href={`/contracts/${contract.id}`} className="font-medium underline underline-offset-2">
              {contract.title}
            </Link>{" "}
            <span className="text-muted-foreground">({contract.status === "draft" ? "draft, waiting for signature" : contract.status === "active" ? "signed and active" : "ended"})</span>
          </p>
        ) : (
          <ActionForm action={draftContract.bind(null, p.id)} submitLabel="Draft the contract" className="flex flex-wrap items-end gap-3">
            <Field label="Contract starts">
              <input name="starts_on" type="date" defaultValue={todayIso()} className={inputClass} />
            </Field>
            {p.status !== "accepted" && <p className="w-full text-xs text-muted-foreground">They haven&apos;t accepted this proposal yet. You can still draft the contract.</p>}
          </ActionForm>
        )}
      </Section>

      <details className="text-sm">
        <summary className="cursor-pointer text-xs text-muted-foreground">Delete this proposal</summary>
        <div className="mt-2">
          <ActionForm action={deleteProposal.bind(null, p.id)} submitLabel="Delete" variant="outline">
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" name="confirm" /> Delete it. The link stops working.
            </label>
          </ActionForm>
        </div>
      </details>
    </div>
  )
}
