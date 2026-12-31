import type { Metadata } from "next"
import { Suspense } from "react"
import { CheckCircle2, Circle, CircleAlert, Clock } from "lucide-react"

import { AssetRow } from "@/components/asset-list"
import { FileUploader } from "@/components/file-uploader"
import { LinkForm } from "@/components/link-form"
import { Empty, Section, Stat, textareaClass } from "@/components/page-header"
import { Badge } from "@/components/ui/badge"
import { Button, buttonVariants } from "@/components/ui/button"
import { fmtDate, fmtDateTime, fmtDay, todayIso } from "@/lib/format"
import { getHubData } from "@/lib/hub"
import { ALL_ACCEPTED, specFor } from "@/lib/specs"
import { getLinkContext, type UploadItem } from "@/lib/upload-links"
import { UploadItemForm } from "../../u/[token]/upload-item"
import { cutoffFor } from "@/lib/hospitality"
import { t } from "@/lib/i18n"
import { terms } from "@/lib/sport"
import { addHubGuests, addHubLink, completePartnerStep, confirmHubUpload, prepareHubUpload, removeHubGuest, requestAllocation, reviewProof } from "./actions"
import { GuestForm } from "./guest-form"
import { RequestForm } from "./request-form"

export const metadata: Metadata = { title: "Partner hub", robots: { index: false, follow: false } }

export default function HubPage({ params }: PageProps<"/hub/[token]">) {
  return (
    <div className="min-h-svh bg-muted/30">
      <Suspense fallback={<div className="mx-auto mt-10 h-40 max-w-4xl animate-pulse rounded-xl bg-muted" />}>
        <HubContent params={params} />
      </Suspense>
      <p className="py-8 text-center text-xs text-muted-foreground">Powered by Starko</p>
    </div>
  )
}

const NAV = ["todo", "artwork", "assets", "tickets", "guests", "proof"] as const

async function HubContent({ params }: { params: PageProps<"/hub/[token]">["params"] }) {
  const { token } = await params
  const result = await getLinkContext(token)
  if (!result.ok) {
    const message = t(({ not_found: "hub.notFound", expired: "hub.expired", revoked: "hub.revoked" } as const)[result.reason])
    return (
      <div className="mx-auto max-w-lg px-4 py-16 text-center">
        <h1 className="text-xl font-semibold">{t("hub.unavailable")}</h1>
        <p className="mt-2 text-sm text-muted-foreground">{message}</p>
      </div>
    )
  }

  const { ctx } = result
  const data = await getHubData(ctx)
  const today = todayIso()
  const openSteps = data.steps.filter((s) => !s.done_at)
  const artworkNeeded = data.items.filter((i) => !i.current)
  const proofToReview = data.proof.filter((p) => p.partner_status === "pending")
  const tickets = data.allocations.filter((a) => a.kind === "tickets")
  const match = terms().match
  const vs = t("vs")
  const fixtureOptions = data.fixtures.map((f) => ({ id: f.id, label: `${vs} ${f.opponent} · ${fmtDay(f.kickoff)}` }))
  const firstName = data.partner.contact_name?.split(" ")[0]

  return (
    <>
      <header className="border-b bg-background">
        <div className="mx-auto flex max-w-5xl flex-col gap-4 px-4 pt-8 pb-0">
          <div>
            <p className="text-sm text-muted-foreground">
              {ctx.organisation.name} × {ctx.partner.name}
            </p>
            <h1 className="mt-1 text-2xl font-semibold tracking-tight">
              {firstName ? t("hub.hi", { name: firstName }) : t("hub.title")}
            </h1>
            <p className="mt-1 text-sm text-muted-foreground">
              {data.partner.tier}
              {data.partner.contract_end ? ` · ${t("hub.runsTo", { date: fmtDate(data.partner.contract_end) })}` : ""}
            </p>
          </div>
          <nav className="-mb-px flex gap-4 overflow-x-auto text-sm">
            {NAV.map((id) => (
              <a key={id} href={`#${id}`} className="shrink-0 border-b-2 border-transparent pb-2 text-muted-foreground hover:border-foreground hover:text-foreground">
                {t(`nav.${id}`)}
              </a>
            ))}
            <a href={`/hub/${ctx.link.token}/report`} className="border-b-2 border-transparent pb-2 font-medium text-primary hover:border-primary">
              {t("nav.report")}
            </a>
          </nav>
        </div>
      </header>

      <main className="mx-auto flex max-w-5xl flex-col gap-6 px-4 py-6">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <Stat
            label={t("stat.todo")}
            value={openSteps.length + artworkNeeded.length}
            detail={openSteps.length + artworkNeeded.length ? t("stat.todoDetail", { steps: openSteps.length, artwork: artworkNeeded.length }) : t("stat.caughtUp")}
          />
          <Stat label={t("stat.artwork")} value={artworkNeeded.length} detail={artworkNeeded[0] ? t("stat.nextDue", { date: fmtDay(artworkNeeded[0].due_date) }) : t("stat.nothingOutstanding")} />
          <Stat
            label={t("stat.tickets")}
            value={tickets.reduce((n, a) => n + a.remaining, 0)}
            detail={tickets.length ? t("stat.ticketsOf", { total: tickets.reduce((n, a) => n + a.total, 0) }) : t("stat.noTickets")}
          />
          <Stat label={t("stat.proof")} value={proofToReview.length} detail={t("stat.signedOff", { n: data.proof.filter((p) => p.partner_status === "approved").length })} />
        </div>

        <div id="todo" className="scroll-mt-4">
          <Section title={t("todo.title")} description={t("todo.desc")} flush>
            {data.steps.length === 0 && <Empty>{t("todo.empty")}</Empty>}
            <ul className="divide-y">
              {data.steps.map((s) => {
                const late = !s.done_at && s.due_date < today
                return (
                  <li key={s.id} className="flex items-center gap-3 px-4 py-3">
                    <form action={completePartnerStep.bind(null, token)}>
                      <input type="hidden" name="stepId" value={s.id} />
                      {s.done_at && <input type="hidden" name="undo" value="1" />}
                      <button type="submit" aria-label={s.done_at ? t("todo.markNotDone") : t("todo.markDone")} className="text-muted-foreground hover:text-foreground">
                        {s.done_at ? <CheckCircle2 className="size-5 text-emerald-600" /> : <Circle className="size-5" />}
                      </button>
                    </form>
                    <div className="min-w-0 flex-1">
                      <p className={`text-sm ${s.done_at ? "text-muted-foreground line-through" : ""}`}>{s.title}</p>
                      <p className="text-xs text-muted-foreground">{s.activation?.title}</p>
                    </div>
                    <span className={`text-xs ${late ? "font-medium text-destructive" : "text-muted-foreground"}`}>
                      {s.done_at ? t("todo.done", { date: fmtDate(s.done_at) }) : t("todo.due", { date: fmtDay(s.due_date) })}
                    </span>
                  </li>
                )
              })}
            </ul>
          </Section>
        </div>

        <div id="artwork" className="scroll-mt-4">
          <Section
            title={t("art.title")}
            description={t("art.desc")}
            flush
          >
            {data.items.length === 0 && <Empty>{t("art.empty")}</Empty>}
            <ul className="divide-y">
              {data.items.map((item) => (
                <ArtworkItem key={item.id} token={token} item={item} vs={vs} />
              ))}
            </ul>
          </Section>
        </div>

        <div id="assets" className="scroll-mt-4">
          <Section
            title={t("assets.title")}
            description={t("assets.desc", { club: ctx.organisation.name })}
            flush
          >
            {data.assets.length === 0 && <Empty>{t("assets.empty")}</Empty>}
            <ul className="divide-y">
              {data.assets.map((a) => (
                <AssetRow key={a.id} asset={a}>
                  <details className="relative">
                    <summary className={`${buttonVariants({ variant: "outline", size: "sm" })} cursor-pointer list-none`}>
                      {t("assets.replace")}
                    </summary>
                    <div className="absolute right-0 z-20 mt-1 w-80 rounded-lg border bg-popover p-3 shadow-lg">
                      <FileUploader
                        prepare={prepareHubUpload.bind(null, token)}
                        confirm={confirmHubUpload.bind(null, token, a.id)}
                        accept={ALL_ACCEPTED.join(",")}
                        notePlaceholder={t("assets.notePlaceholder")}
                        buttonLabel={t("assets.uploadNew")}
                      />
                      <p className="my-3 border-t pt-3 text-xs font-medium text-muted-foreground">{t("assets.orLink")}</p>
                      <LinkForm action={addHubLink.bind(null, token, a.id)} buttonLabel={t("assets.sendLink")} />
                    </div>
                  </details>
                </AssetRow>
              ))}
            </ul>
            <div className="border-t px-4 py-4">
              <p className="mb-2 text-xs font-medium text-muted-foreground">{t("assets.sendNew")}</p>
              <FileUploader
                prepare={prepareHubUpload.bind(null, token)}
                confirm={confirmHubUpload.bind(null, token, null)}
                accept={ALL_ACCEPTED.join(",")}
                askTitle
                askKind
              />
              <p className="mt-4 mb-2 border-t pt-4 text-xs font-medium text-muted-foreground">
                {t("assets.orShare")}
              </p>
              <LinkForm action={addHubLink.bind(null, token, null)} askDetails buttonLabel={t("assets.sendLink")} />
            </div>
            {data.archivedCount > 0 && (
              <p className="border-t px-4 py-2 text-xs text-muted-foreground">
                {t("assets.archived", { n: data.archivedCount })}
              </p>
            )}
          </Section>
        </div>

        <div id="tickets" className="scroll-mt-4">
          <Section title={t("tickets.title")} description={t("tickets.desc", {}, match)} flush>
            {data.allocations.length === 0 && <Empty>{t("tickets.empty")}</Empty>}
            <ul className="grid gap-px bg-border sm:grid-cols-2">
              {data.allocations.map((a) => (
                <li key={a.id} className="bg-card px-4 py-3">
                  <div className="flex items-baseline justify-between">
                    <p className="text-sm font-medium">{a.label}</p>
                    <p className="text-sm tabular-nums">
                      <span className="text-lg font-semibold">{a.remaining}</span>
                      <span className="text-muted-foreground"> / {a.total}</span>
                    </p>
                  </div>
                  <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-muted">
                    <div className="h-full rounded-full bg-primary" style={{ width: `${a.total ? Math.min(100, ((a.used + a.pending) / a.total) * 100) : 0}%` }} />
                  </div>
                  <p className="mt-1 text-xs text-muted-foreground">
                    {t("tickets.used", { n: a.used })}
                    {a.pending ? ` · ${t("tickets.pending", { n: a.pending })}` : ""}
                  </p>
                </li>
              ))}
            </ul>
            {data.allocations.length > 0 && (
              <div className="border-t px-4 py-4">
                <RequestForm
                  action={requestAllocation.bind(null, token)}
                  allocations={data.allocations.map((a) => ({ id: a.id, label: a.label, remaining: a.remaining }))}
                  fixtures={fixtureOptions}
                  labels={{
                    nothingLeft: t("req.nothingLeft"),
                    left: t("req.left", { n: "{n}" }),
                    noMatch: t("req.noMatch", {}, match),
                    howMany: t("req.howMany"),
                    note: t("req.note"),
                    send: t("req.send"),
                  }}
                />
              </div>
            )}
            {data.requests.length > 0 && (
              <ul className="divide-y border-t">
                {data.requests.slice(0, 8).map((r) => (
                  <li key={r.id} className="flex items-center justify-between gap-3 px-4 py-2 text-sm">
                    <span>
                      {r.quantity} × {r.allocation?.label}
                      <span className="text-muted-foreground">{r.fixture ? ` · ${vs} ${r.fixture.opponent}` : ""}</span>
                    </span>
                    <Badge variant={r.status === "confirmed" ? "outline" : "secondary"}>
                      {r.status === "requested" ? t("tickets.awaiting") : r.status === "confirmed" ? t("tickets.confirmed") : t("tickets.declined")}
                    </Badge>
                  </li>
                ))}
              </ul>
            )}
          </Section>
        </div>

        {data.guestRequests.length > 0 && (
          <div id="guests" className="scroll-mt-4">
            <Section title={t("guests.title")} description={t("guests.desc")} flush>
              <ul className="divide-y">
                {data.guestRequests.map((r) => {
                  const cutoff = cutoffFor(r.fixtures.kickoff, data.guestCutoffHours)
                  const open = cutoff > new Date()
                  const left = r.places - r.guests.length
                  return (
                    <li key={r.id} className="px-4 py-3">
                      <div className="flex flex-wrap items-baseline justify-between gap-2">
                        <p className="text-sm font-medium">
                          {vs} {r.fixtures.opponent} · {fmtDay(r.fixtures.kickoff)}
                          <span className="font-normal text-muted-foreground">
                            {" "}
                            · {r.quantity} × {r.allocations?.label ?? "tickets"}
                          </span>
                        </p>
                        <Badge variant={left > 0 && open ? "secondary" : "outline"}>
                          {t("guests.named", { n: r.guests.length, total: r.places })}
                        </Badge>
                      </div>
                      <p className="mt-0.5 text-xs text-muted-foreground">
                        {open ? t("guests.closes", { date: fmtDateTime(cutoff.toISOString()) }) : t("guests.closed", { club: ctx.organisation.name })}
                      </p>
                      {r.guests.length > 0 && (
                        <ul className="mt-2 flex flex-wrap gap-1.5">
                          {r.guests.map((g) => (
                            <li key={g.id} className="flex items-center gap-1 rounded-full border bg-background py-0.5 pr-1 pl-2.5 text-xs">
                              {g.name}
                              {g.dietary && <span className="text-amber-700">· {g.dietary}</span>}
                              {open && (
                                <form action={removeHubGuest.bind(null, token, g.id)}>
                                  <button type="submit" aria-label={t("guests.remove", { name: g.name })} className="rounded-full px-1 text-muted-foreground hover:bg-muted hover:text-foreground">
                                    ×
                                  </button>
                                </form>
                              )}
                            </li>
                          ))}
                        </ul>
                      )}
                      {open && left > 0 && (
                        <GuestForm
                          action={addHubGuests.bind(null, token, r.id)}
                          left={left}
                          labels={{ placeholder: t("guests.placeholder", { n: left }), add: t("guests.add") }}
                        />
                      )}
                    </li>
                  )
                })}
              </ul>
            </Section>
          </div>
        )}

        <div id="proof" className="scroll-mt-4">
          <Section title={t("proof.title")} description={t("proof.desc")} flush>
            {data.proof.length === 0 && <Empty>{t("proof.empty")}</Empty>}
            <ul className="divide-y">
              {data.proof.slice(0, 15).map((p) => (
                <li key={p.id} className="flex flex-col gap-2 px-4 py-3 sm:flex-row sm:items-start">
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-medium">
                      {p.title ?? t("proof.default")}
                      {p.url ? (
                        <a href={p.url} target="_blank" rel="noreferrer noopener" className="ml-2 text-xs font-normal text-primary hover:underline">
                          {t("proof.view")}
                        </a>
                      ) : (
                        <span className="ml-2 text-xs font-normal text-muted-foreground">{t("proof.noFile")}</span>
                      )}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {p.opponent ? `${vs} ${p.opponent} · ` : ""}
                      {fmtDate(p.created_at)}
                      {p.note ? ` · ${p.note}` : ""}
                    </p>
                    {p.partner_comment && <p className="mt-1 text-xs text-amber-900">{t("proof.yourQuery")} “{p.partner_comment}”</p>}
                  </div>
                  {p.partner_status === "pending" ? (
                    <div className="flex flex-col items-end gap-2">
                      <form action={reviewProof.bind(null, token)}>
                        <input type="hidden" name="proofId" value={p.id} />
                        <input type="hidden" name="decision" value="approved" />
                        <Button type="submit" size="sm">{t("proof.signOff")}</Button>
                      </form>
                      <details className="w-full sm:w-72">
                        <summary className="cursor-pointer text-right text-xs text-muted-foreground hover:text-foreground">{t("proof.notRight")}</summary>
                        <form action={reviewProof.bind(null, token)} className="mt-2 flex flex-col gap-2">
                          <input type="hidden" name="proofId" value={p.id} />
                          <input type="hidden" name="decision" value="queried" />
                          <textarea name="comment" required rows={2} placeholder={t("proof.whatsWrong")} className={textareaClass} />
                          <Button type="submit" size="sm" variant="outline">
                            {t("proof.sendQuery")}
                          </Button>
                        </form>
                      </details>
                    </div>
                  ) : p.partner_status === "approved" ? (
                    <Badge variant="outline" className="gap-1 border-emerald-200 bg-emerald-50 text-emerald-800">
                      <CheckCircle2 /> {t("proof.signedOff")}
                    </Badge>
                  ) : (
                    <Badge variant="outline" className="gap-1 border-amber-200 bg-amber-50 text-amber-900">
                      <CircleAlert /> {t("proof.queried")}
                    </Badge>
                  )}
                </li>
              ))}
            </ul>
          </Section>
        </div>
      </main>
    </>
  )
}

function ArtworkItem({ token, item, vs }: { token: string; item: UploadItem; vs: string }) {
  const spec = specFor(item.placement)
  return (
    <li className="flex flex-col gap-3 px-4 py-4">
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-sm font-medium">{item.title}</p>
          <p className="text-xs text-muted-foreground">
            {item.fixture ? `${vs} ${item.fixture.opponent} · ` : ""}
            {t("todo.due", { date: fmtDay(item.due_date) })} · {spec.label}: {spec.description}
          </p>
        </div>
        {item.current ? (
          <Badge variant="outline" className="gap-1 border-emerald-200 bg-emerald-50 text-emerald-800">
            <CheckCircle2 /> {t("art.received")}
          </Badge>
        ) : item.lastFailed ? (
          <Badge variant="outline" className="gap-1 border-amber-200 bg-amber-50 text-amber-900">
            <CircleAlert /> {t("art.needsFixing")}
          </Badge>
        ) : (
          <Badge variant="secondary" className="gap-1">
            <Clock /> {t("art.needed")}
          </Badge>
        )}
      </div>
      {item.current && (
        <p className="text-xs text-muted-foreground">
          {t("art.current")} <span className="text-foreground">{item.current.file_name}</span> (v{item.current.version})
        </p>
      )}
      {!item.current && item.lastFailed && (
        <p className="text-xs text-amber-900">
          {t("art.failed", { file: item.lastFailed.file_name })} {item.lastFailed.spec_notes}
        </p>
      )}
      <UploadItemForm token={token} obligationId={item.id} accept={spec.accepts.join(",")} />
    </li>
  )
}
