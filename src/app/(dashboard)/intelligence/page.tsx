import type { Metadata } from "next"
import Link from "next/link"
import { ExternalLink, Lightbulb } from "lucide-react"

import { ActionForm, Field } from "@/components/action-form"
import { Empty, PageHeader, Section, Stat, inputClass } from "@/components/page-header"
import { Button, buttonVariants } from "@/components/ui/button"
import { addDays, fmtDate, todayIso } from "@/lib/format"
import { SIGNAL_LABELS, SIGNAL_STYLE, draftMessage, type Signal } from "@/lib/intel"
import { createAdminClient } from "@/lib/supabase/admin"
import { getWorkspace } from "@/lib/workspace"

import { addProspect, checkNews, dealFromSignal, setStatus, updateWatch } from "./actions"

export const metadata: Metadata = { title: "Intelligence" }

type Item = {
  id: string
  title: string
  url: string
  source: string | null
  published_at: string | null
  signal: Signal
  summary: string | null
  suggested_action: string | null
  status: "new" | "actioned" | "dismissed"
  deal_id: string | null
  partner_id: string | null
  prospect_id: string | null
  partners: { name: string; contact_name: string | null; contact_email: string | null } | null
  prospects: { name: string; contact_name: string | null; contact_email: string | null } | null
}

const VIEWS = { new: "To review", actioned: "Done", dismissed: "Dismissed" } as const

export default async function IntelligencePage({ searchParams }: PageProps<"/intelligence">) {
  const sp = await searchParams
  const view = (typeof sp.view === "string" && sp.view in VIEWS ? sp.view : "new") as keyof typeof VIEWS
  const signal = typeof sp.signal === "string" && sp.signal in SIGNAL_LABELS ? (sp.signal as Signal) : null
  const who = typeof sp.who === "string" && ["partners", "prospects"].includes(sp.who) ? sp.who : null

  const workspace = await getWorkspace()
  const org = workspace.organisation!.id
  const supabase = createAdminClient()
  let q = supabase
    .from("intel_items")
    .select(
      "id, title, url, source, published_at, signal, summary, suggested_action, status, deal_id, partner_id, prospect_id, partners(name, contact_name, contact_email), prospects(name, contact_name, contact_email)"
    )
    .eq("organisation_id", org)
    .eq("status", view)
    .order("published_at", { ascending: false, nullsFirst: false })
    .limit(60)
  if (signal) q = q.eq("signal", signal)
  if (who === "partners") q = q.not("partner_id", "is", null)
  if (who === "prospects") q = q.not("prospect_id", "is", null)

  const [{ data }, { data: counts }, { data: partners }, { data: prospects }] = await Promise.all([
    q,
    supabase.from("intel_items").select("signal, status, published_at").eq("organisation_id", org).eq("status", "new"),
    supabase.from("partners").select("id, name, news_query, watch_news, news_checked_at").eq("organisation_id", org).order("name"),
    supabase
      .from("prospects")
      .select("id, name, sector, news_query, watch_news, news_checked_at")
      .eq("organisation_id", org)
      .is("partner_id", null)
      .order("name"),
  ])
  const items = (data ?? []) as unknown as Item[]
  const toReview = counts ?? []
  const weekAgo = addDays(todayIso(), -7)
  const club = workspace.organisation!.name

  const href = (patch: Record<string, string | null>) => {
    const next = { view, signal, who, ...patch }
    const params = new URLSearchParams()
    for (const [k, v] of Object.entries(next)) if (v && !(k === "view" && v === "new")) params.set(k, v)
    const s = params.toString()
    return s ? `/intelligence?${s}` : "/intelligence"
  }
  const card = (i: Item) => {
            const company = i.partners ?? i.prospects
            const draft = company?.contact_email
              ? `mailto:${company.contact_email}?subject=${encodeURIComponent(`${club} and ${company.name}`)}&body=${encodeURIComponent(
                  draftMessage(i, company.name, company.contact_name, workspace.displayName || "", club)
                )}`
              : null
            return (
              <article key={i.id} className="rounded-xl border bg-card p-4">
                <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                  <span className={`rounded border px-1.5 py-0.5 text-[11px] ${SIGNAL_STYLE[i.signal]}`}>{SIGNAL_LABELS[i.signal]}</span>
                  <span className="font-medium text-foreground">{company?.name}</span>
                  <span>{i.partner_id ? "Partner" : "Prospect"}</span>
                  <span>·</span>
                  <span>
                    {i.source}
                    {i.published_at ? `, ${fmtDate(i.published_at)}` : ""}
                  </span>
                </div>
                <a href={i.url} target="_blank" rel="noreferrer" className="mt-2 flex items-start gap-1.5 font-medium hover:underline">
                  <span className="flex-1">{i.title}</span>
                  <ExternalLink className="mt-1 size-3.5 shrink-0 text-muted-foreground" />
                </a>
                {i.summary && <p className="mt-1 text-sm text-muted-foreground">{i.summary}</p>}
                {i.suggested_action && (
                  <p className="mt-3 flex items-start gap-2 rounded-lg bg-muted/60 px-3 py-2 text-sm">
                    <Lightbulb className="mt-0.5 size-4 shrink-0 text-amber-600" />
                    {i.suggested_action}
                  </p>
                )}
                <div className="mt-3 flex flex-wrap items-center gap-2">
                  {i.deal_id ? (
                    <Link href={`/pipeline/${i.deal_id}`} className={buttonVariants({ size: "sm", variant: "outline" })}>
                      Open deal
                    </Link>
                  ) : (
                    i.signal !== "risk" && (
                      <form action={dealFromSignal.bind(null, i.id)}>
                        <Button type="submit" size="sm">
                          Add to pipeline
                        </Button>
                      </form>
                    )
                  )}
                  {draft && i.signal !== "risk" && (
                    <a href={draft} className={buttonVariants({ size: "sm", variant: "outline" })}>
                      Draft an email
                    </a>
                  )}
                  {i.partner_id && i.signal === "risk" && (
                    <Link href={`/partners/${i.partner_id}`} className={buttonVariants({ size: "sm", variant: "outline" })}>
                      Open partner
                    </Link>
                  )}
                  {view === "new" ? (
                    <>
                      <form action={setStatus.bind(null, i.id, "actioned")}>
                        <Button type="submit" size="sm" variant="ghost">
                          Done
                        </Button>
                      </form>
                      <form action={setStatus.bind(null, i.id, "dismissed")}>
                        <Button type="submit" size="sm" variant="ghost">
                          Not relevant
                        </Button>
                      </form>
                    </>
                  ) : (
                    <form action={setStatus.bind(null, i.id, "new")}>
                      <Button type="submit" size="sm" variant="ghost">
                        Move back to review
                      </Button>
                    </form>
                  )}
                </div>
              </article>
            )
  }

  const chip = (active: boolean) =>
    `rounded-full border px-2.5 py-1 text-xs ${active ? "border-foreground bg-foreground text-background" : "bg-card hover:bg-muted"}`

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Intelligence"
        description="News about your partners and the companies you'd like as partners, checked every morning. Each item comes with a suggested next move, and one click turns it into a deal."
        actions={
          <ActionForm action={checkNews} submitLabel="Check for news now" variant="outline" className="flex flex-row-reverse items-center gap-2">
            {null}
          </ActionForm>
        }
      />

      <div className="grid gap-3 sm:grid-cols-3">
        <Stat label="To review" value={toReview.length} detail={`${toReview.filter((i) => (i.published_at ?? "") >= weekAgo).length} from the last week`} />
        <Stat
          label="Opportunities"
          value={toReview.filter((i) => ["funding", "expansion", "leadership", "results", "award"].includes(i.signal)).length}
          detail="Funding, growth, new leaders, results"
        />
        <Stat label="Risks" value={toReview.filter((i) => i.signal === "risk").length} detail="Cuts, losses, closures" />
      </div>

      <div className="flex flex-col gap-2">
        <div className="flex flex-wrap gap-1.5">
          {(Object.keys(VIEWS) as (keyof typeof VIEWS)[]).map((v) => (
            <Link key={v} href={href({ view: v })} scroll={false} className={chip(view === v)}>
              {VIEWS[v]}
            </Link>
          ))}
          <span className="mx-1 w-px bg-border" />
          <Link href={href({ who: null })} scroll={false} className={chip(!who)}>
            Everyone
          </Link>
          <Link href={href({ who: "partners" })} scroll={false} className={chip(who === "partners")}>
            Partners
          </Link>
          <Link href={href({ who: "prospects" })} scroll={false} className={chip(who === "prospects")}>
            Prospects
          </Link>
        </div>
        <div className="flex flex-wrap gap-1.5">
          <Link href={href({ signal: null })} scroll={false} className={chip(!signal)}>
            All signals
          </Link>
          {(Object.keys(SIGNAL_LABELS) as Signal[]).map((s) => (
            <Link key={s} href={href({ signal: s })} scroll={false} className={chip(signal === s)}>
              {SIGNAL_LABELS[s]}
            </Link>
          ))}
        </div>
      </div>

      <div className="flex flex-col gap-3">
        {items.length ? (
          <>
            {(view === "new" && !signal ? items.filter((i) => i.signal !== "other") : items).map(card)}
            {view === "new" && !signal && items.some((i) => i.signal === "other") && (
              <details className="rounded-xl border bg-card">
                <summary className="cursor-pointer px-4 py-3 text-sm text-muted-foreground">
                  Other news ({items.filter((i) => i.signal === "other").length}): worth a skim before your next conversation
                </summary>
                <div className="flex flex-col gap-3 border-t p-3">{items.filter((i) => i.signal === "other").map(card)}</div>
              </details>
            )}
          </>
        ) : (
          <div className="rounded-xl border bg-card">
            <Empty>
              {view === "new"
                ? "Nothing to review. Starko checks every morning, or press Check for news now."
                : "Nothing here."}
            </Empty>
          </div>
        )}
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <Section title="Add a company to watch" description="A business you'd like as a partner. Starko checks the news for it every morning.">
          <ActionForm action={addProspect} submitLabel="Add and check the news" resetOnSuccess>
            <div className="flex flex-col gap-2 sm:flex-row">
              <Field label="Company">
                <input name="name" required placeholder="e.g. Harbourside Motors" className={inputClass} />
              </Field>
              <Field label="Sector">
                <input name="sector" placeholder="e.g. Car dealership" className={inputClass} />
              </Field>
            </div>
            <div className="flex flex-col gap-2 sm:flex-row">
              <Field label="Contact name">
                <input name="contact_name" className={inputClass} />
              </Field>
              <Field label="Contact email">
                <input name="contact_email" type="email" className={inputClass} />
              </Field>
            </div>
            <div className="flex flex-col gap-2 sm:flex-row">
              <Field label="Website">
                <input name="website" className={inputClass} />
              </Field>
              <Field label="LinkedIn page" hint="For your reference. Starko doesn't read LinkedIn.">
                <input name="linkedin_url" placeholder="https://www.linkedin.com/company/…" className={inputClass} />
              </Field>
            </div>
            <Field label="News search" hint={'Optional. If the name is common, narrow it, e.g. "Harbourside Motors" Bristol'}>
              <input name="news_query" className={inputClass} />
            </Field>
          </ActionForm>
        </Section>

        <Section title="Watch list" description="Turn off companies with too much irrelevant news, or narrow their search." flush>
          {(partners?.length ?? 0) + (prospects?.length ?? 0) ? (
            <ul className="max-h-[520px] divide-y overflow-y-auto">
              {[
                ...(prospects ?? []).map((p) => ({ ...p, kind: "prospect" as const })),
                ...(partners ?? []).map((p) => ({ ...p, kind: "partner" as const, sector: null })),
              ].map((c) => (
                <li key={c.id} className="px-4 py-2.5">
                  <details>
                    <summary className="flex cursor-pointer list-none items-center gap-2 text-sm">
                      <span className={`size-2 shrink-0 rounded-full ${c.watch_news ? "bg-emerald-500" : "bg-muted-foreground/30"}`} />
                      <span className="flex-1 truncate">{c.name}</span>
                      <span className="text-xs text-muted-foreground">{c.kind === "partner" ? "Partner" : "Prospect"}</span>
                      <span className="hidden text-xs text-muted-foreground sm:inline">
                        {c.news_checked_at ? `checked ${fmtDate(c.news_checked_at)}` : "not checked yet"}
                      </span>
                    </summary>
                    <div className="mt-2">
                      <ActionForm action={updateWatch.bind(null, c.kind, c.id)}>
                        <label className="flex items-center gap-2 text-sm">
                          <input type="checkbox" name="watch_news" defaultChecked={c.watch_news} /> Watch the news for {c.name}
                        </label>
                        <Field label="News search" hint="Leave empty to search for the name">
                          <input name="news_query" defaultValue={c.news_query ?? ""} placeholder={`"${c.name}"`} className={inputClass} />
                        </Field>
                      </ActionForm>
                    </div>
                  </details>
                </li>
              ))}
            </ul>
          ) : (
            <Empty>Nothing to watch yet.</Empty>
          )}
        </Section>
      </div>
    </div>
  )
}
