import type { Metadata } from "next"
import Link from "next/link"
import { ExternalLink, FileText } from "lucide-react"

import { ActionForm, Field } from "@/components/action-form"
import { FileUploader } from "@/components/file-uploader"
import { LinkForm } from "@/components/link-form"
import { Empty, PageHeader, Section, Stat, inputClass, selectClass, textareaClass } from "@/components/page-header"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { cn } from "cn"
import { addDays, fmtDate, fmtDay, relativeDue, todayIso } from "@/lib/format"
import { CHANNEL_LABELS } from "@/lib/partners"
import { PROOF_ACCEPTED } from "@/lib/specs"
import { signedReadUrls } from "@/lib/storage"
import { createAdminClient } from "@/lib/supabase/admin"
import { getWorkspace } from "@/lib/workspace"
import {
  addProofLink,
  confirmProofUpload,
  createObligation,
  prepareProofUpload,
  setObligationStatus,
  updateObligation,
} from "./actions"

export const metadata: Metadata = { title: "Obligations" }

type Obligation = {
  id: string
  title: string
  placement: string | null
  source: "league" | "contract"
  requires_asset: boolean
  asset_id: string | null
  due_date: string
  status: "open" | "in_progress" | "delivered"
  notes: string | null
  partner_id: string | null
  fixture_id: string | null
  partners: { id: string; name: string } | null
  fixtures: { opponent: string; kickoff: string } | null
  proof: {
    id: string
    file_path: string | null
    file_name: string | null
    external_url: string | null
    note: string | null
    partner_status: string
    created_at: string
  }[]
}

const VIEWS = [
  { key: "open", label: "To deliver" },
  { key: "delivered", label: "Delivered" },
  { key: "all", label: "All" },
] as const

const STATUS = {
  open: { label: "Open", className: "" },
  in_progress: { label: "In progress", className: "border-sky-200 bg-sky-50 text-sky-800" },
  delivered: { label: "Delivered", className: "border-emerald-200 bg-emerald-50 text-emerald-800" },
} as const

function ObligationFields({
  o,
  partners,
  fixtures,
  defaults,
}: {
  o?: Obligation
  partners: { id: string; name: string }[]
  fixtures: { id: string; label: string }[]
  defaults?: { partner?: string; fixture?: string }
}) {
  return (
    <>
      <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
        <Field label="Partner">
          <select name="partnerId" defaultValue={o?.partner_id ?? defaults?.partner ?? ""} className={selectClass}>
            <option value="">None (league or club)</option>
            {partners.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Match">
          <select name="fixtureId" defaultValue={o?.fixture_id ?? defaults?.fixture ?? ""} className={selectClass}>
            <option value="">Not tied to a match</option>
            {fixtures.map((f) => (
              <option key={f.id} value={f.id}>
                {f.label}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Placement">
          <select name="placement" defaultValue={o?.placement ?? "led"} className={selectClass}>
            {Object.entries(CHANNEL_LABELS)
              .filter(([k]) => k !== "web")
              .map(([k, label]) => (
                <option key={k} value={k}>
                  {label}
                </option>
              ))}
          </select>
        </Field>
        <Field label="Due" hint="Leave empty to use the match date">
          <input type="date" name="due_date" defaultValue={o?.due_date} className={inputClass} />
        </Field>
      </div>
      <div className="grid gap-2 sm:grid-cols-[2fr_1fr]">
        <Field label="Deliverable">
          <input name="title" required defaultValue={o?.title} placeholder="e.g. LED rotation, 2 × 30 seconds" className={inputClass} />
        </Field>
        <Field label="Source">
          <select name="source" defaultValue={o?.source ?? "contract"} className={selectClass}>
            <option value="contract">Partner contract</option>
            <option value="league">League requirement</option>
          </select>
        </Field>
      </div>
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" name="requires_asset" defaultChecked={o ? o.requires_asset : true} className="size-4" />
        Needs artwork from the partner
      </label>
      <Field label="Notes">
        <textarea name="notes" rows={2} defaultValue={o?.notes ?? ""} className={textareaClass} />
      </Field>
    </>
  )
}

export default async function ObligationsPage({ searchParams }: PageProps<"/obligations">) {
  const sp = await searchParams
  const view = (VIEWS.find((v) => v.key === sp.view)?.key ?? "open") as (typeof VIEWS)[number]["key"]
  const partnerFilter = typeof sp.partner === "string" ? sp.partner : null
  const fixtureFilter = typeof sp.fixture === "string" ? sp.fixture : null
  // Only the opened row gets its full panel (proof, upload, edit form), which keeps the page light.
  const openId = typeof sp.open === "string" ? sp.open : null

  const workspace = await getWorkspace()
  const org = workspace.organisation!.id
  const supabase = createAdminClient()
  const [obRes, partnersRes, fixturesRes] = await Promise.all([
    supabase
      .from("obligations")
      .select(
        "id, title, placement, source, requires_asset, asset_id, due_date, status, notes, partner_id, fixture_id, partners(id, name), fixtures(opponent, kickoff), proof(id, file_path, file_name, external_url, note, partner_status, created_at)"
      )
      .eq("organisation_id", org)
      .order("due_date")
      .limit(500),
    supabase.from("partners").select("id, name").eq("organisation_id", org).order("name"),
    supabase.from("fixtures").select("id, opponent, kickoff, is_home").eq("organisation_id", org).order("kickoff", { ascending: false }).limit(60),
  ])
  if (obRes.error) throw new Error(obRes.error.message)

  const all = (obRes.data ?? []) as unknown as Obligation[]
  const partners = partnersRes.data ?? []
  const fixtures = (fixturesRes.data ?? []).map((f) => ({ id: f.id, label: `${f.is_home ? "vs" : "at"} ${f.opponent} · ${fmtDay(f.kickoff)}` }))
  const today = todayIso()

  let list = all.filter((o) => (view === "all" ? true : view === "delivered" ? o.status === "delivered" : o.status !== "delivered"))
  if (partnerFilter) list = list.filter((o) => o.partner_id === partnerFilter)
  if (fixtureFilter) list = list.filter((o) => o.fixture_id === fixtureFilter)
  if (view === "delivered") list = [...list].reverse()
  list = list.slice(0, 150)

  const urls = await signedReadUrls(list.filter((o) => o.id === openId).flatMap((o) => o.proof.map((p) => p.file_path)))
  const open = all.filter((o) => o.status !== "delivered")
  const counts = {
    open: open.length,
    overdue: open.filter((o) => o.due_date < today).length,
    week: open.filter((o) => o.due_date >= today && o.due_date <= addDays(today, 7)).length,
    noProof: all.filter((o) => o.status === "delivered" && o.proof.length === 0).length,
  }

  const href = (next: Record<string, string | null>) => {
    const p = new URLSearchParams()
    const merged = { view: view === "open" ? null : view, partner: partnerFilter, fixture: fixtureFilter, open: null, ...next }
    for (const [k, v] of Object.entries(merged)) if (v) p.set(k, v)
    const qs = p.toString()
    return qs ? `/obligations?${qs}` : "/obligations"
  }

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Obligations"
        description="Every deliverable owed to partners and the league. Mark it delivered by adding the proof: a photo, playout log or report."
      />

      <div className="grid gap-3 sm:grid-cols-4">
        <Stat label="To deliver" value={counts.open} />
        <Stat label="Overdue" value={counts.overdue} detail={counts.overdue ? "Past their due date" : "Nothing late"} />
        <Stat label="Due in 7 days" value={counts.week} />
        <Stat label="Delivered without proof" value={counts.noProof} detail="Add proof so partners can see it" />
      </div>

      <details className="rounded-xl border bg-card" open={all.length === 0}>
        <summary className="cursor-pointer px-4 py-3 text-sm font-semibold">Add a deliverable</summary>
        <div className="border-t px-4 py-4">
          <ActionForm action={createObligation} submitLabel="Add deliverable" resetOnSuccess>
            <ObligationFields partners={partners} fixtures={fixtures} defaults={{ partner: partnerFilter ?? undefined, fixture: fixtureFilter ?? undefined }} />
          </ActionForm>
        </div>
      </details>

      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex gap-1 rounded-lg bg-muted p-1">
          {VIEWS.map((v) => (
            <Link
              key={v.key}
              href={href({ view: v.key === "open" ? null : v.key })}
              className={cn("rounded-md px-3 py-1 text-sm", v.key === view ? "bg-background font-medium shadow-sm" : "text-muted-foreground hover:text-foreground")}
            >
              {v.label}
            </Link>
          ))}
        </div>
        <form className="flex flex-wrap gap-2" action="/obligations">
          {view !== "open" && <input type="hidden" name="view" value={view} />}
          <select name="partner" defaultValue={partnerFilter ?? ""} className={selectClass}>
            <option value="">All partners</option>
            {partners.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
          <select name="fixture" defaultValue={fixtureFilter ?? ""} className={selectClass}>
            <option value="">All matches</option>
            {fixtures.map((f) => (
              <option key={f.id} value={f.id}>
                {f.label}
              </option>
            ))}
          </select>
          <Button type="submit" variant="outline" size="sm" className="h-8">
            Filter
          </Button>
        </form>
      </div>

      <Section title={VIEWS.find((v) => v.key === view)!.label} description={`${list.length} items`} flush>
        {list.length === 0 && <Empty>Nothing here.</Empty>}
        <ul className="divide-y">
          {list.map((o) => {
            const late = o.status !== "delivered" && o.due_date < today
            const isOpen = o.id === openId
            return (
              <li key={o.id} id={`o-${o.id}`}>
                <div>
                  <Link
                    href={href({ open: isOpen ? null : o.id })}
                    scroll={false}
                    aria-expanded={isOpen}
                    className={`flex flex-wrap items-center gap-3 px-4 py-3 hover:bg-muted/50 ${isOpen ? "bg-muted/40" : ""}`}
                  >
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-medium">{o.title}</p>
                      <p className="text-xs text-muted-foreground">
                        {o.partners?.name ?? (o.source === "league" ? "League" : "Club")}
                        {o.fixtures ? ` · vs ${o.fixtures.opponent}` : ""}
                        {o.placement ? ` · ${CHANNEL_LABELS[o.placement] ?? o.placement}` : ""} ·{" "}
                        <span className={late ? "font-medium text-destructive" : ""}>
                          due {fmtDay(o.due_date)} ({relativeDue(o.due_date)})
                        </span>
                      </p>
                    </div>
                    {o.requires_asset && o.status !== "delivered" && (
                      <Badge variant={o.asset_id ? "outline" : "secondary"}>{o.asset_id ? "Artwork in" : "Needs artwork"}</Badge>
                    )}
                    {o.proof.length > 0 && <Badge variant="outline">{o.proof.length} proof</Badge>}
                    <Badge variant="outline" className={STATUS[o.status].className}>
                      {STATUS[o.status].label}
                    </Badge>
                  </Link>

                  {isOpen && (
                  <div className="grid gap-6 border-t bg-muted/20 px-4 py-4 lg:grid-cols-2">
                    <div className="flex flex-col gap-3">
                      <p className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">Proof of delivery</p>
                      {o.proof.length > 0 && (
                        <ul className="flex flex-col gap-1.5">
                          {o.proof.map((p) => {
                            const url = p.external_url ?? (p.file_path ? urls.get(p.file_path) : undefined)
                            return (
                              <li key={p.id} className="flex items-center gap-2 text-sm">
                                {p.external_url ? <ExternalLink className="size-3.5 text-muted-foreground" /> : <FileText className="size-3.5 text-muted-foreground" />}
                                {url ? (
                                  <a href={url} target="_blank" rel="noreferrer noopener" className="truncate hover:underline">
                                    {p.file_name ?? (p.external_url ? "Linked proof" : (p.note ?? "Proof"))}
                                  </a>
                                ) : (
                                  <span className="truncate text-muted-foreground">{p.note ?? "Recorded, no file attached"}</span>
                                )}
                                <span className="shrink-0 text-xs text-muted-foreground">
                                  {fmtDate(p.created_at)} · {p.partner_status === "approved" ? "signed off" : p.partner_status === "queried" ? "queried" : "awaiting partner"}
                                </span>
                              </li>
                            )
                          })}
                        </ul>
                      )}
                      <FileUploader
                        prepare={prepareProofUpload.bind(null, o.id)}
                        confirm={confirmProofUpload.bind(null, o.id)}
                        accept={PROOF_ACCEPTED.join(",")}
                        notePlaceholder="What does this show? e.g. playout log, 2 × 30s each half"
                        buttonLabel="Upload proof"
                      />
                      <p className="text-xs text-muted-foreground">Or link to it (e.g. a playout report in SharePoint):</p>
                      <LinkForm action={addProofLink.bind(null, o.id)} buttonLabel="Add proof link" />
                      <div className="flex flex-wrap items-center gap-2 border-t pt-3">
                        <span className="text-xs text-muted-foreground">Status:</span>
                        {(["open", "in_progress", "delivered"] as const)
                          .filter((s) => s !== o.status)
                          .map((s) => (
                            <form key={s} action={setObligationStatus}>
                              <input type="hidden" name="obligationId" value={o.id} />
                              <input type="hidden" name="status" value={s} />
                              <Button type="submit" size="sm" variant="ghost">
                                Mark {STATUS[s].label.toLowerCase()}
                              </Button>
                            </form>
                          ))}
                      </div>
                    </div>
                    <div className="flex flex-col gap-3">
                      <p className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">Details</p>
                      <ActionForm action={updateObligation.bind(null, o.id)}>
                        <ObligationFields o={o} partners={partners} fixtures={fixtures} />
                      </ActionForm>
                    </div>
                  </div>
                  )}
                </div>
              </li>
            )
          })}
        </ul>
      </Section>
    </div>
  )
}
