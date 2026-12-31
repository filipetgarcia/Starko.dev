import type { Metadata } from "next"
import Link from "next/link"
import { notFound } from "next/navigation"
import { ArrowLeft, ExternalLink, Mail, BarChart3 } from "lucide-react"

import { AssetRow } from "@/components/asset-list"
import { CopyLinkButton } from "@/components/copy-link-button"
import { ActionForm } from "@/components/action-form"
import { FileUploader } from "@/components/file-uploader"
import { PartnerFields } from "@/components/partner-fields"
import { LinkForm } from "@/components/link-form"
import { Empty, PageHeader, Section, Stat, inputClass, selectClass } from "@/components/page-header"
import { Badge } from "@/components/ui/badge"
import { Button, buttonVariants } from "@/components/ui/button"
import { fmtDate, fmtDateTime, fmtDay, hoursAgoIso, plural, relativeDue } from "@/lib/format"
import { KIND_LABELS, getPartnerDetail } from "@/lib/partners"
import { createAdminClient } from "@/lib/supabase/admin"
import { ALL_ACCEPTED } from "@/lib/specs"
import { HealthCard } from "@/components/health-card"
import { getPartnerHealth } from "@/lib/health"
import { getWorkspace } from "@/lib/workspace"
import {
  addAllocation,
  addClubLink,
  archiveAsset,
  confirmClubUpload,
  decideRequest,
  raiseRequest,
  ensureHubLink,
  prepareClubUpload,
  restoreAsset,
  updatePartner,
} from "../actions"

const CHANNEL_TEXT: Record<string, string> = {
  hub: "from their hub",
  inbox: "from a forwarded email",
  email: "by email",
  phone: "by phone",
  in_person: "in person",
  other: "outside Starko",
  club: "logged by the club",
}

export const metadata: Metadata = { title: "Partner" }

const PROOF_LABEL = { pending: "Awaiting partner", approved: "Signed off", queried: "Queried" } as const

export default async function PartnerPage({ params }: PageProps<"/partners/[id]">) {
  const { id } = await params
  const workspace = await getWorkspace()
  const detail = await getPartnerDetail(workspace.organisation!.id, id)
  if (!detail) notFound()
  const [{ data: contracts }, healthMap] = await Promise.all([
    createAdminClient()
      .from("contracts")
      .select("id, title, starts_on, ends_on, status, contract_rights(id)")
      .eq("organisation_id", workspace.organisation!.id)
      .eq("partner_id", id)
      .order("ends_on", { ascending: false }),
    getPartnerHealth(workspace.organisation!.id, id),
  ])
  const { data: recent } = await createAdminClient()
    .from("activity_log")
    .select("id, actor, actor_kind, summary, created_at")
    .eq("organisation_id", workspace.organisation!.id)
    .eq("partner_id", id)
    .order("created_at", { ascending: false })
    .limit(8)
  const health = healthMap.get(id)
  const { data: upcoming } = await createAdminClient()
    .from("fixtures")
    .select("id, opponent, kickoff, is_home")
    .eq("organisation_id", workspace.organisation!.id)
    .gte("kickoff", hoursAgoIso(6))
    .order("kickoff")
    .limit(30)

  const { partner, assets, allocations, requests, obligations, proof, activations, hubToken } = detail
  const live = assets.filter((a) => a.lifecycle !== "archived")
  const archived = assets.filter((a) => a.lifecycle === "archived")
  const byKind = Object.entries(
    live.reduce<Record<string, typeof live>>((acc, a) => ((acc[a.kind] ??= []).push(a), acc), {})
  )
  const pendingRequests = requests.filter((r) => r.status === "requested")
  const queried = proof.filter((p) => p.partner_status === "queried")

  return (
    <div className="flex flex-col gap-6">
      <Link href="/partners" className="flex w-fit items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-4" /> Partners
      </Link>

      <PageHeader
        eyebrow={partner.tier}
        title={partner.name}
        description={
          <>
            {partner.contact_name}
            {partner.contact_email && (
              <>
                {" · "}
                <a href={`mailto:${partner.contact_email}`} className="inline-flex items-center gap-1 hover:underline">
                  <Mail className="size-3" />
                  {partner.contact_email}
                </a>
              </>
            )}
            {partner.contract_end ? ` · contract ends ${fmtDate(partner.contract_end)}` : ""}
          </>
        }
        actions={
          <>
            <Link href={`/report/${partner.id}`} className={buttonVariants({ variant: "outline", size: "sm" })}>
              <BarChart3 /> Report
            </Link>
          {hubToken ? (
            <>
              <CopyLinkButton path={`/hub/${hubToken}`} />
              <Link href={`/hub/${hubToken}`} target="_blank" className={buttonVariants({ variant: "outline", size: "sm" })}>
                <ExternalLink /> Open partner hub
              </Link>
            </>
          ) : (
            <form action={ensureHubLink}>
              <input type="hidden" name="partnerId" value={partner.id} />
              <Button type="submit" size="sm">Create partner hub link</Button>
            </form>
          )}
          </>
        }
      />

      <details className="rounded-xl border bg-card">
        <summary className="cursor-pointer px-4 py-3 text-sm font-medium text-muted-foreground hover:text-foreground">Edit partner details</summary>
        <div className="border-t px-4 py-4">
          <ActionForm action={updatePartner.bind(null, partner.id)}>
            <PartnerFields p={partner} />
          </ActionForm>
        </div>
      </details>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Stat label="Live assets" value={live.length} detail={`${archived.length} in the archive`} />
        <Stat label="Open obligations" value={obligations.length} detail={`${obligations.filter((o) => !o.asset_id).length} still need artwork`} />
        <Stat
          label="Requests to review"
          value={pendingRequests.length}
          detail={pendingRequests.length ? "Tickets and hospitality" : "Nothing waiting"}
        />
        <Stat label="Proof queried" value={queried.length} detail={`${proof.filter((p) => p.partner_status === "approved").length} signed off`} />
      </div>

      {health && <HealthCard h={health} />}

      <Section
        title="Asset library"
        description="What's live for this partner right now. Older versions move to the archive, so nothing is lost."
        flush
      >
        {byKind.length === 0 && <Empty>No live assets yet.</Empty>}
        {byKind.map(([kind, list]) => (
          <div key={kind}>
            <p className="bg-muted/40 px-4 py-1.5 text-xs font-medium text-muted-foreground">{KIND_LABELS[kind] ?? kind}</p>
            <ul className="divide-y">
              {list.map((a) => (
                <AssetRow key={a.id} asset={a}>
                  <details className="group relative">
                    <summary className={buttonVariants({ variant: "ghost", size: "sm" }) + " cursor-pointer list-none"}>
                      New version
                    </summary>
                    <div className="absolute right-0 z-20 mt-1 w-80 rounded-lg border bg-popover p-3 shadow-lg">
                      <FileUploader
                        prepare={prepareClubUpload.bind(null, partner.id)}
                        confirm={confirmClubUpload.bind(null, partner.id, a.id)}
                        accept={ALL_ACCEPTED.join(",")}
                        notePlaceholder="What changed?"
                        buttonLabel="Replace"
                      />
                      <p className="my-3 border-t pt-3 text-xs font-medium text-muted-foreground">Or link to the new version</p>
                      <LinkForm action={addClubLink.bind(null, partner.id, a.id)} buttonLabel="Link new version" />
                    </div>
                  </details>
                  <form action={archiveAsset}>
                    <input type="hidden" name="assetId" value={a.id} />
                    <input type="hidden" name="partnerId" value={partner.id} />
                    <Button type="submit" variant="ghost" size="sm" className="text-muted-foreground">
                      Archive
                    </Button>
                  </form>
                </AssetRow>
              ))}
            </ul>
          </div>
        ))}
        <div className="border-t px-4 py-4">
          <p className="mb-2 text-xs font-medium text-muted-foreground">Add an asset</p>
          <FileUploader
            prepare={prepareClubUpload.bind(null, partner.id)}
            confirm={confirmClubUpload.bind(null, partner.id, null)}
            accept={ALL_ACCEPTED.join(",")}
            askTitle
            askKind
          />
          <p className="mt-4 mb-2 border-t pt-4 text-xs font-medium text-muted-foreground">
            Or link to a file in SharePoint, OneDrive, Google Drive or Dropbox
          </p>
          <LinkForm action={addClubLink.bind(null, partner.id, null)} askDetails />
        </div>
        {archived.length > 0 && (
          <details className="border-t">
            <summary className="cursor-pointer px-4 py-3 text-sm font-medium text-muted-foreground hover:text-foreground">
              Archive · {plural(archived.length, "asset")}
            </summary>
            <ul className="divide-y border-t">
              {archived.map((a) => (
                <AssetRow key={a.id} asset={a}>
                  <form action={restoreAsset}>
                    <input type="hidden" name="assetId" value={a.id} />
                    <input type="hidden" name="partnerId" value={partner.id} />
                    <Button type="submit" variant="outline" size="sm">
                      Make live again
                    </Button>
                  </form>
                </AssetRow>
              ))}
            </ul>
          </details>
        )}
      </Section>

      <div className="grid gap-6 lg:grid-cols-2">
        <Section title="Allocations" description="Season entitlements. Partners request these from their hub." flush>
          {allocations.length === 0 && <Empty>No allocations set up.</Empty>}
          <ul className="divide-y">
            {allocations.map((a) => {
              const pct = a.total ? Math.round(((a.used + a.pending) / a.total) * 100) : 0
              return (
                <li key={a.id} className="px-4 py-3">
                  <div className="flex items-baseline justify-between gap-2">
                    <p className="text-sm font-medium">{a.label}</p>
                    <p className="text-sm tabular-nums">
                      <span className="font-semibold">{a.remaining}</span>
                      <span className="text-muted-foreground"> of {a.total} left</span>
                    </p>
                  </div>
                  <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-muted">
                    <div className="h-full rounded-full bg-primary" style={{ width: `${Math.min(100, pct)}%` }} />
                  </div>
                  <p className="mt-1 text-xs text-muted-foreground">
                    {a.used} used · {a.pending} requested · {a.season}
                  </p>
                </li>
              )
            })}
          </ul>
          <form action={addAllocation} className="flex flex-col gap-2 border-t px-4 py-3 sm:flex-row">
            <input type="hidden" name="partnerId" value={partner.id} />
            <select name="kind" className={selectClass} defaultValue="tickets">
              <option value="tickets">Tickets</option>
              <option value="hospitality">Hospitality</option>
              <option value="parking">Parking</option>
              <option value="experience">Experience</option>
              <option value="other">Other</option>
            </select>
            <input name="label" required placeholder="e.g. Matchday tickets" className={inputClass} />
            <input name="total" required type="number" min={0} placeholder="Total" className={`${inputClass} sm:w-24`} />
            <input
              name="guests_per_unit"
              type="number"
              min={1}
              max={100}
              placeholder="Guests each"
              title="For boxes or tables: how many guests one unit holds"
              className={`${inputClass} sm:w-28`}
            />
            <Button type="submit" variant="outline" size="sm" className="h-8">
              Add
            </Button>
          </form>
        </Section>

        <Section id="tickets" title="Requests" description="Ticket and hospitality requests: from their hub, forwarded emails, or logged by your team." flush>
          {requests.length === 0 && <Empty>No requests yet.</Empty>}
          <ul className="divide-y">
            {requests.slice(0, 12).map((r) => (
              <li key={r.id} className="flex items-center gap-3 px-4 py-3">
                <div className="min-w-0 flex-1">
                  <p className="text-sm">
                    <span className="font-medium">{r.quantity}</span> × {r.allocation?.label}
                    {r.fixture ? ` · vs ${r.fixture.opponent}` : ""}
                  </p>
                  <p className="truncate text-xs text-muted-foreground">
                    {fmtDate(r.created_at)} · {CHANNEL_TEXT[r.channel ?? (r.requested_by === "partner" ? "hub" : r.requested_by)] ?? `via ${r.requested_by}`}
                    {r.raised_by && r.requested_by === "club" ? `, logged by ${r.raised_by}` : ""}
                    {r.decided_by && r.status !== "requested" ? ` · ${r.status === "confirmed" ? "confirmed" : "declined"} by ${r.decided_by}` : ""}
                    {r.note ? ` · “${r.note}”` : ""}
                  </p>
                </div>
                {r.status === "requested" ? (
                  <div className="flex gap-1">
                    {(["confirmed", "declined"] as const).map((s) => (
                      <form key={s} action={decideRequest}>
                        <input type="hidden" name="requestId" value={r.id} />
                        <input type="hidden" name="partnerId" value={partner.id} />
                        <input type="hidden" name="status" value={s} />
                        <Button type="submit" size="sm" variant={s === "confirmed" ? "default" : "ghost"}>
                          {s === "confirmed" ? "Confirm" : "Decline"}
                        </Button>
                      </form>
                    ))}
                  </div>
                ) : (
                  <Badge variant={r.status === "confirmed" ? "outline" : "secondary"}>
                    {r.status === "confirmed" ? "Confirmed" : "Declined"}
                  </Badge>
                )}
              </li>
            ))}
          </ul>
          {allocations.length > 0 && (
            <details className="border-t">
              <summary className="cursor-pointer px-4 py-2.5 text-sm text-muted-foreground">Log a request they made by email or phone</summary>
              <div className="px-4 pb-4">
                <ActionForm action={raiseRequest.bind(null, partner.id)} submitLabel="Log request" resetOnSuccess>
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 [&>*]:w-full [&>*]:min-w-0">
                    <select name="allocationId" required className={selectClass} aria-label="Allocation" defaultValue={allocations[0]?.id}>
                      {allocations.map((a) => (
                        <option key={a.id} value={a.id}>
                          {a.label} ({a.remaining} left)
                        </option>
                      ))}
                    </select>
                    <select name="fixtureId" className={selectClass} aria-label="Match" defaultValue={upcoming?.[0]?.id ?? ""}>
                      <option value="">No specific match</option>
                      {(upcoming ?? []).map((f) => (
                        <option key={f.id} value={f.id}>
                          {f.is_home ? "vs" : "at"} {f.opponent} · {fmtDay(f.kickoff)}
                        </option>
                      ))}
                    </select>
                    <input name="quantity" type="number" min={1} required placeholder="How many" className={inputClass} />
                    <select name="channel" className={selectClass} aria-label="How they asked" defaultValue="email">
                      <option value="email">They emailed</option>
                      <option value="phone">They phoned</option>
                      <option value="in_person">In person</option>
                      <option value="other">Other</option>
                    </select>
                  </div>
                  <input name="note" placeholder="Note, e.g. names to follow" className={inputClass} />
                  <label className="flex items-center gap-2 text-sm">
                    <input type="checkbox" name="confirm" /> Confirm it now
                  </label>
                </ActionForm>
              </div>
            </details>
          )}
        </Section>

        <Section
          title="Open obligations"
          description="Contract and league deliverables still to do."
          actions={
            <Link href={`/obligations?partner=${partner.id}`} className={buttonVariants({ variant: "outline", size: "sm" })}>
              Manage and add proof
            </Link>
          }
          flush
        >
          {obligations.length === 0 && <Empty>Everything is delivered.</Empty>}
          <ul className="divide-y">
            {obligations.map((o) => (
              <li key={o.id} className="flex items-center gap-3 px-4 py-2.5">
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm">{o.title}</p>
                  <p className="text-xs text-muted-foreground">
                    {o.fixtures ? `vs ${o.fixtures.opponent} · ` : ""}due {fmtDay(o.due_date)}
                  </p>
                </div>
                {o.asset_id ? <Badge variant="outline">Artwork in</Badge> : <Badge variant="secondary">Needs artwork</Badge>}
              </li>
            ))}
          </ul>
        </Section>

        <Section
          title="Activations"
          description="Plans of action for this partner."
          actions={
            <Link href={`/activations?partner=${partner.id}`} className={buttonVariants({ variant: "outline", size: "sm" })}>
              Plan activation
            </Link>
          }
          flush
        >
          {activations.length === 0 && <Empty>No activations planned.</Empty>}
          <ul className="divide-y">
            {activations.map((a) => (
              <li key={a.id}>
                <Link href={`/activations/${a.id}`} className="flex items-center gap-3 px-4 py-2.5 hover:bg-muted/50">
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium">{a.title}</p>
                    <p className="text-xs text-muted-foreground">
                      {fmtDay(a.activation_date)} · {relativeDue(a.activation_date)}
                    </p>
                  </div>
                  <span className="text-xs tabular-nums text-muted-foreground">
                    {a.done}/{a.steps} steps
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </Section>
      </div>

      <Section
        title="Contracts"
        description="Rights entered here create this partner's deliverables and allocations automatically."
        actions={
          <Link href="/contracts" className={buttonVariants({ variant: "outline", size: "sm" })}>
            Add a contract
          </Link>
        }
        flush
      >
        {contracts?.length ? (
          <ul className="divide-y">
            {contracts.map((c) => (
              <li key={c.id}>
                <Link href={`/contracts/${c.id}`} className="flex items-center justify-between gap-3 px-4 py-2.5 hover:bg-muted/50">
                  <span className="min-w-0">
                    <span className="block truncate text-sm font-medium">{c.title}</span>
                    <span className="text-xs text-muted-foreground">
                      {fmtDate(c.starts_on)} {c.starts_on.slice(0, 4)} to {fmtDate(c.ends_on)} {c.ends_on.slice(0, 4)} ·{" "}
                      {(c.contract_rights as unknown[]).length} rights
                    </span>
                  </span>
                  <span className="text-xs text-muted-foreground">
                    {c.status === "active" ? "Active" : c.status === "draft" ? "Draft" : "Ended"}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        ) : (
          <Empty>No contract yet. Deliverables for this partner are entered by hand.</Empty>
        )}
      </Section>

      <Section
        title="Recent activity"
        description="Changes by your team and by the partner in their hub."
        actions={
          <Link href={`/activity?partner=${id}`} className="text-xs text-muted-foreground underline">
            Full log
          </Link>
        }
        flush
      >
        {recent?.length ? (
          <ul className="divide-y">
            {recent.map((r) => (
              <li key={r.id} className="flex items-start gap-3 px-4 py-2 text-sm">
                <span className="w-24 shrink-0 text-xs text-muted-foreground">{fmtDateTime(r.created_at)}</span>
                <span className="min-w-0 flex-1">
                  <span className="font-medium">{r.actor}</span> {r.summary}
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <Empty>Nothing recorded yet.</Empty>
        )}
      </Section>

      <Section title="Proof of delivery" description="What the partner has seen, and whether they've signed it off." flush>
        {proof.length === 0 && <Empty>No proof yet.</Empty>}
        <ul className="divide-y">
          {proof.slice(0, 10).map((p) => (
            <li key={p.id} className="flex items-start gap-3 px-4 py-2.5">
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm">
                  {p.title ?? "Proof"}
                  {p.url && (
                    <a href={p.url} target="_blank" rel="noreferrer noopener" className="ml-2 text-xs text-muted-foreground hover:underline">
                      View
                    </a>
                  )}
                </p>
                <p className="text-xs text-muted-foreground">
                  {fmtDate(p.created_at)}
                  {p.note ? ` · ${p.note}` : ""}
                </p>
                {p.partner_comment && <p className="mt-1 text-xs text-amber-900">Partner: “{p.partner_comment}”</p>}
              </div>
              <Badge
                variant={p.partner_status === "approved" ? "outline" : "secondary"}
                className={p.partner_status === "queried" ? "border-amber-200 bg-amber-50 text-amber-900" : undefined}
              >
                {PROOF_LABEL[p.partner_status]}
              </Badge>
            </li>
          ))}
        </ul>
        {proof.length > 10 && (
          <div className="border-t px-4 py-2 text-right">
            <Link href="/proof" className="text-xs text-muted-foreground hover:underline">
              All proof →
            </Link>
          </div>
        )}
      </Section>
    </div>
  )
}
