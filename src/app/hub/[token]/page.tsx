import type { Metadata } from "next"
import { Suspense } from "react"
import { CheckCircle2, Circle, CircleAlert, Clock } from "lucide-react"

import { AssetRow } from "@/components/asset-list"
import { FileUploader } from "@/components/file-uploader"
import { LinkForm } from "@/components/link-form"
import { Empty, Section, Stat, textareaClass } from "@/components/page-header"
import { Badge } from "@/components/ui/badge"
import { Button, buttonVariants } from "@/components/ui/button"
import { fmtDate, fmtDateTime, fmtDay, plural, todayIso } from "@/lib/format"
import { getHubData } from "@/lib/hub"
import { ALL_ACCEPTED, specFor } from "@/lib/specs"
import { getLinkContext, type UploadItem } from "@/lib/upload-links"
import { UploadItemForm } from "../../u/[token]/upload-item"
import { cutoffFor } from "@/lib/hospitality"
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

const NAV = [
  ["todo", "To do"],
  ["artwork", "Artwork"],
  ["assets", "Your assets"],
  ["tickets", "Tickets & hospitality"],
  ["guests", "Guests"],
  ["proof", "Proof"],
] as const

async function HubContent({ params }: { params: PageProps<"/hub/[token]">["params"] }) {
  const { token } = await params
  const result = await getLinkContext(token)
  if (!result.ok) {
    const message = {
      not_found: "This link doesn't exist. Check you copied the whole link.",
      expired: "This link has expired. Ask the club to send you a new one.",
      revoked: "This link has been switched off. Ask the club to send you a new one.",
    }[result.reason]
    return (
      <div className="mx-auto max-w-lg px-4 py-16 text-center">
        <h1 className="text-xl font-semibold">Link not available</h1>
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
  const fixtureOptions = data.fixtures.map((f) => ({ id: f.id, label: `vs ${f.opponent} · ${fmtDay(f.kickoff)}` }))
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
              {firstName ? `Hi ${firstName}, here's your partnership` : "Your partnership"}
            </h1>
            <p className="mt-1 text-sm text-muted-foreground">
              {data.partner.tier}
              {data.partner.contract_end ? ` · partnership runs to ${fmtDate(data.partner.contract_end)}` : ""}
            </p>
          </div>
          <nav className="-mb-px flex gap-4 overflow-x-auto text-sm">
            {NAV.map(([id, label]) => (
              <a key={id} href={`#${id}`} className="border-b-2 border-transparent pb-2 text-muted-foreground hover:border-foreground hover:text-foreground">
                {label}
              </a>
            ))}
            <a href={`/hub/${ctx.link.token}/report`} className="border-b-2 border-transparent pb-2 font-medium text-primary hover:border-primary">
              Your report
            </a>
          </nav>
        </div>
      </header>

      <main className="mx-auto flex max-w-5xl flex-col gap-6 px-4 py-6">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <Stat
            label="Things to do"
            value={openSteps.length + artworkNeeded.length}
            detail={openSteps.length + artworkNeeded.length ? `${plural(openSteps.length, "step")} · ${artworkNeeded.length} artwork` : "All caught up"}
          />
          <Stat label="Artwork needed" value={artworkNeeded.length} detail={artworkNeeded[0] ? `Next due ${fmtDay(artworkNeeded[0].due_date)}` : "Nothing outstanding"} />
          <Stat
            label="Tickets left this season"
            value={tickets.reduce((n, a) => n + a.remaining, 0)}
            detail={tickets.length ? `of ${tickets.reduce((n, a) => n + a.total, 0)}` : "No ticket allocation"}
          />
          <Stat label="Proof to review" value={proofToReview.length} detail={`${data.proof.filter((p) => p.partner_status === "approved").length} signed off`} />
        </div>

        <div id="todo" className="scroll-mt-4">
          <Section title="Your to-dos" description="Things the club needs from you for upcoming activations." flush>
            {data.steps.length === 0 && <Empty>Nothing for you to do right now.</Empty>}
            <ul className="divide-y">
              {data.steps.map((s) => {
                const late = !s.done_at && s.due_date < today
                return (
                  <li key={s.id} className="flex items-center gap-3 px-4 py-3">
                    <form action={completePartnerStep.bind(null, token)}>
                      <input type="hidden" name="stepId" value={s.id} />
                      {s.done_at && <input type="hidden" name="undo" value="1" />}
                      <button type="submit" aria-label={s.done_at ? "Mark as not done" : "Mark as done"} className="text-muted-foreground hover:text-foreground">
                        {s.done_at ? <CheckCircle2 className="size-5 text-emerald-600" /> : <Circle className="size-5" />}
                      </button>
                    </form>
                    <div className="min-w-0 flex-1">
                      <p className={`text-sm ${s.done_at ? "text-muted-foreground line-through" : ""}`}>{s.title}</p>
                      <p className="text-xs text-muted-foreground">{s.activation?.title}</p>
                    </div>
                    <span className={`text-xs ${late ? "font-medium text-destructive" : "text-muted-foreground"}`}>
                      {s.done_at ? `Done ${fmtDate(s.done_at)}` : `Due ${fmtDay(s.due_date)}`}
                    </span>
                  </li>
                )
              })}
            </ul>
          </Section>
        </div>

        <div id="artwork" className="scroll-mt-4">
          <Section
            title="Artwork needed"
            description="Upload against each item. Every file is checked against the club's spec the moment it arrives."
            flush
          >
            {data.items.length === 0 && <Empty>Nothing to upload right now.</Empty>}
            <ul className="divide-y">
              {data.items.map((item) => (
                <ArtworkItem key={item.id} token={token} item={item} />
              ))}
            </ul>
          </Section>
        </div>

        <div id="assets" className="scroll-mt-4">
          <Section
            title="Your assets at the club"
            description={`What ${ctx.organisation.name} is using for you right now. Upload a new version and the old one is archived, not lost.`}
            flush
          >
            {data.assets.length === 0 && <Empty>No assets yet.</Empty>}
            <ul className="divide-y">
              {data.assets.map((a) => (
                <AssetRow key={a.id} asset={a}>
                  <details className="relative">
                    <summary className={`${buttonVariants({ variant: "outline", size: "sm" })} cursor-pointer list-none`}>
                      Replace
                    </summary>
                    <div className="absolute right-0 z-20 mt-1 w-80 rounded-lg border bg-popover p-3 shadow-lg">
                      <FileUploader
                        prepare={prepareHubUpload.bind(null, token)}
                        confirm={confirmHubUpload.bind(null, token, a.id)}
                        accept={ALL_ACCEPTED.join(",")}
                        notePlaceholder="When should this go live? Anything the club should know?"
                        buttonLabel="Upload new version"
                      />
                      <p className="my-3 border-t pt-3 text-xs font-medium text-muted-foreground">Or share a link to it</p>
                      <LinkForm action={addHubLink.bind(null, token, a.id)} buttonLabel="Send link" />
                    </div>
                  </details>
                </AssetRow>
              ))}
            </ul>
            <div className="border-t px-4 py-4">
              <p className="mb-2 text-xs font-medium text-muted-foreground">Send something new (logos, guidelines, campaign artwork)</p>
              <FileUploader
                prepare={prepareHubUpload.bind(null, token)}
                confirm={confirmHubUpload.bind(null, token, null)}
                accept={ALL_ACCEPTED.join(",")}
                askTitle
                askKind
              />
              <p className="mt-4 mb-2 border-t pt-4 text-xs font-medium text-muted-foreground">
                Or share a link (SharePoint, OneDrive, Google Drive, Dropbox)
              </p>
              <LinkForm action={addHubLink.bind(null, token, null)} askDetails buttonLabel="Send link" />
            </div>
            {data.archivedCount > 0 && (
              <p className="border-t px-4 py-2 text-xs text-muted-foreground">
                {plural(data.archivedCount, "older version")} kept in the club&apos;s archive.
              </p>
            )}
          </Section>
        </div>

        <div id="tickets" className="scroll-mt-4">
          <Section title="Tickets & hospitality" description="What's left this season. Request for a match and the club confirms." flush>
            {data.allocations.length === 0 && <Empty>No allocations on this partnership.</Empty>}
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
                    {a.used} used{a.pending ? ` · ${a.pending} awaiting confirmation` : ""}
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
                />
              </div>
            )}
            {data.requests.length > 0 && (
              <ul className="divide-y border-t">
                {data.requests.slice(0, 8).map((r) => (
                  <li key={r.id} className="flex items-center justify-between gap-3 px-4 py-2 text-sm">
                    <span>
                      {r.quantity} × {r.allocation?.label}
                      <span className="text-muted-foreground">{r.fixture ? ` · vs ${r.fixture.opponent}` : ""}</span>
                    </span>
                    <Badge variant={r.status === "confirmed" ? "outline" : "secondary"}>
                      {r.status === "requested" ? "Awaiting club" : r.status === "confirmed" ? "Confirmed" : "Declined"}
                    </Badge>
                  </li>
                ))}
              </ul>
            )}
          </Section>
        </div>

        {data.guestRequests.length > 0 && (
          <div id="guests" className="scroll-mt-4">
            <Section title="Your guests" description="Add the names of everyone coming, and any dietary needs, so they're on the list at the door." flush>
              <ul className="divide-y">
                {data.guestRequests.map((r) => {
                  const cutoff = cutoffFor(r.fixtures.kickoff, data.guestCutoffHours)
                  const open = cutoff > new Date()
                  const left = r.places - r.guests.length
                  return (
                    <li key={r.id} className="px-4 py-3">
                      <div className="flex flex-wrap items-baseline justify-between gap-2">
                        <p className="text-sm font-medium">
                          vs {r.fixtures.opponent} · {fmtDay(r.fixtures.kickoff)}
                          <span className="font-normal text-muted-foreground">
                            {" "}
                            · {r.quantity} × {r.allocations?.label ?? "tickets"}
                          </span>
                        </p>
                        <Badge variant={left > 0 && open ? "secondary" : "outline"}>
                          {r.guests.length} of {r.places} named
                        </Badge>
                      </div>
                      <p className="mt-0.5 text-xs text-muted-foreground">
                        {open ? `Names close ${fmtDateTime(cutoff.toISOString())}` : `Names closed. Contact ${ctx.organisation.name} for changes.`}
                      </p>
                      {r.guests.length > 0 && (
                        <ul className="mt-2 flex flex-wrap gap-1.5">
                          {r.guests.map((g) => (
                            <li key={g.id} className="flex items-center gap-1 rounded-full border bg-background py-0.5 pr-1 pl-2.5 text-xs">
                              {g.name}
                              {g.dietary && <span className="text-amber-700">· {g.dietary}</span>}
                              {open && (
                                <form action={removeHubGuest.bind(null, token, g.id)}>
                                  <button type="submit" aria-label={`Remove ${g.name}`} className="rounded-full px-1 text-muted-foreground hover:bg-muted hover:text-foreground">
                                    ×
                                  </button>
                                </form>
                              )}
                            </li>
                          ))}
                        </ul>
                      )}
                      {open && left > 0 && <GuestForm action={addHubGuests.bind(null, token, r.id)} left={left} />}
                    </li>
                  )
                })}
              </ul>
            </Section>
          </div>
        )}

        <div id="proof" className="scroll-mt-4">
          <Section title="Proof of delivery" description="Photos, playout logs and reports for what the club delivered. Sign off, or tell us if something's not right." flush>
            {data.proof.length === 0 && <Empty>No proof shared yet.</Empty>}
            <ul className="divide-y">
              {data.proof.slice(0, 15).map((p) => (
                <li key={p.id} className="flex flex-col gap-2 px-4 py-3 sm:flex-row sm:items-start">
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-medium">
                      {p.title ?? "Delivery proof"}
                      {p.url ? (
                        <a href={p.url} target="_blank" rel="noreferrer noopener" className="ml-2 text-xs font-normal text-primary hover:underline">
                          View proof
                        </a>
                      ) : (
                        <span className="ml-2 text-xs font-normal text-muted-foreground">No file attached yet</span>
                      )}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {p.opponent ? `vs ${p.opponent} · ` : ""}
                      {fmtDate(p.created_at)}
                      {p.note ? ` · ${p.note}` : ""}
                    </p>
                    {p.partner_comment && <p className="mt-1 text-xs text-amber-900">Your query: “{p.partner_comment}”</p>}
                  </div>
                  {p.partner_status === "pending" ? (
                    <div className="flex flex-col items-end gap-2">
                      <form action={reviewProof.bind(null, token)}>
                        <input type="hidden" name="proofId" value={p.id} />
                        <input type="hidden" name="decision" value="approved" />
                        <Button type="submit" size="sm">Sign off</Button>
                      </form>
                      <details className="w-full sm:w-72">
                        <summary className="cursor-pointer text-right text-xs text-muted-foreground hover:text-foreground">Something&apos;s not right</summary>
                        <form action={reviewProof.bind(null, token)} className="mt-2 flex flex-col gap-2">
                          <input type="hidden" name="proofId" value={p.id} />
                          <input type="hidden" name="decision" value="queried" />
                          <textarea name="comment" required rows={2} placeholder="What's wrong?" className={textareaClass} />
                          <Button type="submit" size="sm" variant="outline">
                            Send query
                          </Button>
                        </form>
                      </details>
                    </div>
                  ) : p.partner_status === "approved" ? (
                    <Badge variant="outline" className="gap-1 border-emerald-200 bg-emerald-50 text-emerald-800">
                      <CheckCircle2 /> Signed off
                    </Badge>
                  ) : (
                    <Badge variant="outline" className="gap-1 border-amber-200 bg-amber-50 text-amber-900">
                      <CircleAlert /> Queried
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

function ArtworkItem({ token, item }: { token: string; item: UploadItem }) {
  const spec = specFor(item.placement)
  return (
    <li className="flex flex-col gap-3 px-4 py-4">
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-sm font-medium">{item.title}</p>
          <p className="text-xs text-muted-foreground">
            {item.fixture ? `vs ${item.fixture.opponent} · ` : ""}Due {fmtDay(item.due_date)} · {spec.label}: {spec.description}
          </p>
        </div>
        {item.current ? (
          <Badge variant="outline" className="gap-1 border-emerald-200 bg-emerald-50 text-emerald-800">
            <CheckCircle2 /> Received
          </Badge>
        ) : item.lastFailed ? (
          <Badge variant="outline" className="gap-1 border-amber-200 bg-amber-50 text-amber-900">
            <CircleAlert /> Needs fixing
          </Badge>
        ) : (
          <Badge variant="secondary" className="gap-1">
            <Clock /> Needed
          </Badge>
        )}
      </div>
      {item.current && (
        <p className="text-xs text-muted-foreground">
          Current file: <span className="text-foreground">{item.current.file_name}</span> (v{item.current.version})
        </p>
      )}
      {!item.current && item.lastFailed && (
        <p className="text-xs text-amber-900">
          {item.lastFailed.file_name} didn&apos;t meet the spec. {item.lastFailed.spec_notes}
        </p>
      )}
      <UploadItemForm token={token} obligationId={item.id} accept={spec.accepts.join(",")} />
    </li>
  )
}
