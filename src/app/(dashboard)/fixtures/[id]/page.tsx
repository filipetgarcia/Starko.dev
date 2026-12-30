import type { Metadata } from "next"
import Link from "next/link"
import { notFound } from "next/navigation"
import { ArrowLeft, Check, Mail, MoreHorizontal, Printer, X } from "lucide-react"

import { ActionForm, Field } from "@/components/action-form"
import { CopyTextButton } from "@/components/copy-text-button"
import { Empty, inputClass, PageHeader, Section, Stat, selectClass, textareaClass } from "@/components/page-header"
import { buttonVariants } from "@/components/ui/button"
import { fmtDateTime, relativeDue } from "@/lib/format"
import { getSetup, getSheet, SOURCE_KIND_LABELS, supplierList, type SheetItem, type Source } from "@/lib/matchday"
import { createAdminClient } from "@/lib/supabase/admin"
import { getWorkspace } from "@/lib/workspace"

import {
  addChecklistItem,
  addSheetItem,
  deleteSheetItem,
  refreshDeliverables,
  saveMatchDetails,
  setItemState,
  startMatchSheet,
  toggleChecked,
  toggleChecklist,
} from "./actions"

export const metadata: Metadata = { title: "Match" }

const STATE_STYLE = {
  new: "bg-yellow-100 dark:bg-yellow-500/20",
  removing: "bg-red-100 dark:bg-red-500/20",
  running: "",
} as const

function ItemRow({ item }: { item: SheetItem }) {
  const checked = Boolean(item.checked_at)
  return (
    <li className="group flex items-start gap-2 py-1">
      <form action={toggleChecked.bind(null, item.id)}>
        <button
          type="submit"
          aria-label={checked ? `Mark ${item.title} as not checked` : `Mark ${item.title} as checked`}
          className={`mt-0.5 flex size-4 items-center justify-center rounded border ${checked ? "border-primary bg-primary text-primary-foreground" : "border-input bg-background"}`}
        >
          {checked && <Check className="size-3" />}
        </button>
      </form>
      <div className="min-w-0 flex-1">
        <span className={`rounded px-1 text-sm ${STATE_STYLE[item.state]} ${checked ? "text-muted-foreground line-through" : ""}`}>
          {item.title}
        </span>
        {item.note && <span className="ml-1 text-xs text-muted-foreground">{item.note}</span>}
        {item.state === "new" && <span className="ml-1 text-[11px] font-medium text-yellow-700">New</span>}
        {item.state === "removing" && <span className="ml-1 text-[11px] font-medium text-red-700">Coming off</span>}
        {item.obligation && (
          <span className="ml-1 text-[11px] text-muted-foreground">· {item.obligation.status === "delivered" ? "delivered" : "deliverable"}</span>
        )}
      </div>
      {/* Keyed on state so the menu closes once a choice is made */}
      <details key={item.state} className="relative">
        <summary className="flex size-6 cursor-pointer list-none items-center justify-center rounded text-muted-foreground hover:bg-muted" aria-label={`Options for ${item.title}`}>
          <MoreHorizontal className="size-4" />
        </summary>
        <div className="absolute right-0 z-10 mt-1 flex w-44 flex-col rounded-lg border bg-popover p-1 text-sm shadow-md">
          {(["new", "running", "removing"] as const)
            .filter((s) => s !== item.state)
            .map((s) => (
              <form key={s} action={setItemState.bind(null, item.id, s)}>
                <button type="submit" className="w-full rounded px-2 py-1.5 text-left hover:bg-muted">
                  {s === "new" ? "Mark as new" : s === "running" ? "Keep running" : "Coming off this match"}
                </button>
              </form>
            ))}
          <form action={deleteSheetItem.bind(null, item.id)}>
            <button type="submit" className="flex w-full items-center gap-1 rounded px-2 py-1.5 text-left text-destructive hover:bg-muted">
              <X className="size-3.5" /> Delete line
            </button>
          </form>
        </div>
      </details>
    </li>
  )
}

function ScreenColumn({ items, sources }: { items: SheetItem[]; sources: Source[] }) {
  const order = [...sources].sort((a, b) => a.position - b.position)
  const groups = [...order.map((s) => ({ id: s.id, name: s.name })), { id: null, name: "Other" }]
    .map((g) => ({ ...g, items: items.filter((i) => (i.source_id ?? null) === g.id) }))
    .filter((g) => g.items.length)
  if (!groups.length) return <p className="py-2 text-sm text-muted-foreground">Nothing on this screen yet.</p>
  return (
    <div className="flex flex-col gap-3">
      {groups.map((g) => {
        const subgroups = [...new Set(g.items.map((i) => i.subgroup ?? ""))]
        return (
          <div key={g.id ?? "other"}>
            <p className="text-sm font-semibold">{g.name}</p>
            {subgroups.map((sg) => (
              <div key={sg} className={sg ? "ml-3 mt-1" : ""}>
                {sg && <p className="text-xs font-medium text-muted-foreground">{sg}</p>}
                <ul className={sg ? "ml-1" : ""}>
                  {g.items
                    .filter((i) => (i.subgroup ?? "") === sg)
                    .map((i) => (
                      <ItemRow key={i.id} item={i} />
                    ))}
                </ul>
              </div>
            ))}
          </div>
        )
      })}
    </div>
  )
}

export default async function MatchPage({ params }: PageProps<"/fixtures/[id]">) {
  const { id } = await params
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound()
  const workspace = await getWorkspace()
  const org = workspace.organisation!.id
  const supabase = createAdminClient()
  const { data: fixture } = await supabase
    .from("fixtures")
    .select("id, opponent, competition, kickoff, is_home, matchday_sponsor_id, match_ball_sponsor_id, sheet_notes, sheet_started_at")
    .eq("id", id)
    .eq("organisation_id", org)
    .maybeSingle()
  if (!fixture) notFound()

  const [setup, sheet, { data: partners }, { count: deliverables }] = await Promise.all([
    getSetup(org),
    getSheet(org, id),
    supabase.from("partners").select("id, name").eq("organisation_id", org).order("name"),
    supabase.from("obligations").select("id", { count: "exact", head: true }).eq("fixture_id", id).neq("status", "delivered"),
  ])
  const { screens, sources } = setup
  const { items, checklist } = sheet
  const partnerName = (pid: string | null) => partners?.find((p) => p.id === pid)?.name
  const matchTitle = `${workspace.organisation!.name} ${fixture.is_home ? "v" : "at"} ${fixture.opponent}`
  const when = fmtDateTime(fixture.kickoff)
  const toCheck = items.filter((i) => i.state !== "removing" && !i.checked_at).length
  const doneTasks = checklist.filter((c) => c.done_at).length

  return (
    <div className="flex flex-col gap-6">
      <Link href="/fixtures" className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-4" /> Fixtures
      </Link>
      <PageHeader
        eyebrow={`${fixture.competition ?? "Match"} · ${fixture.is_home ? "Home" : "Away"} · ${relativeDue(fixture.kickoff.slice(0, 10))}`}
        title={`${fixture.is_home ? "vs" : "at"} ${fixture.opponent}`}
        description={`${when} · Matchday sponsor: ${partnerName(fixture.matchday_sponsor_id) ?? "none"} · Match ball: ${partnerName(fixture.match_ball_sponsor_id) ?? "none"}`}
        actions={
          <>
            <Link href={`/obligations?fixture=${id}`} className={buttonVariants({ variant: "outline", size: "sm" })}>
              Deliverables{deliverables ? ` (${deliverables} open)` : ""}
            </Link>
            {fixture.sheet_started_at && (
              <Link href={`/print/match/${id}`} target="_blank" className={buttonVariants({ variant: "outline", size: "sm" })}>
                <Printer /> Print sheet
              </Link>
            )}
          </>
        }
      />

      <details className="rounded-xl border bg-card">
        <summary className="cursor-pointer px-4 py-3 text-sm font-medium text-muted-foreground hover:text-foreground">
          Matchday sponsor, match ball sponsor and notes
        </summary>
        <div className="border-t px-4 py-4">
          <ActionForm action={saveMatchDetails.bind(null, id)}>
            <div className="flex flex-col gap-2 sm:flex-row">
              {(["matchday_sponsor_id", "match_ball_sponsor_id"] as const).map((k) => (
                <Field key={k} label={k === "matchday_sponsor_id" ? "Matchday sponsor" : "Match ball sponsor"}>
                  <select name={k} defaultValue={fixture[k] ?? ""} className={selectClass}>
                    <option value="">None</option>
                    {partners?.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                  </select>
                </Field>
              ))}
            </div>
            <Field label="Notes">
              <textarea name="sheet_notes" rows={3} defaultValue={fixture.sheet_notes ?? ""} className={textareaClass} />
            </Field>
          </ActionForm>
        </div>
      </details>

      {!screens.length ? (
        <Section title="Matchday sheet">
          <p className="text-sm text-muted-foreground">
            Set up your screens first: LED, exterior screen, in-bowl and so on.{" "}
            <Link href="/matchday-packs" className="font-medium text-primary underline-offset-4 hover:underline">
              Go to matchday setup
            </Link>
          </p>
        </Section>
      ) : !fixture.sheet_started_at ? (
        <Section title="Matchday sheet" description="What runs on every screen at this match, who it's from, what's new and what's coming off.">
          <div className="flex flex-col gap-3">
            <p className="text-sm text-muted-foreground">
              Starting the sheet copies everything still running from the last match, so you only mark what&apos;s changed. Partner
              deliverables for this match are added automatically, and the checklist starts from your template.
            </p>
            <ActionForm action={startMatchSheet.bind(null, id)} submitLabel="Start the matchday sheet" className="flex items-center gap-3">
              {null}
            </ActionForm>
          </div>
        </Section>
      ) : (
        <>
          <div className="grid gap-3 sm:grid-cols-4">
            <Stat label="New this match" value={items.filter((i) => i.state === "new").length} detail="Highlighted yellow" />
            <Stat label="Coming off" value={items.filter((i) => i.state === "removing").length} detail="Highlighted red" />
            <Stat label="Still to check" value={toCheck} detail={toCheck ? "Not yet received and checked" : "Everything checked"} />
            <Stat label="Checklist" value={`${doneTasks}/${checklist.length}`} detail={doneTasks === checklist.length ? "All done" : "Tasks done"} />
          </div>

          <Section
            title="New content"
            description="Tick a line once the artwork is received and checked. Use ··· to mark it new, keep it running or take it off."
            actions={
              <ActionForm action={refreshDeliverables.bind(null, id)} submitLabel="Add missing deliverables" variant="outline" className="flex items-center gap-2">
                {null}
              </ActionForm>
            }
            flush
          >
            <div className="grid divide-y lg:grid-cols-2 lg:divide-x lg:divide-y-0">
              {screens.map((screen) => {
                const mine = items.filter((i) => i.screen_id === screen.id)
                const list = supplierList(screen, items, sources, { title: matchTitle, when })
                const mailto = screen.supplier_email
                  ? `mailto:${screen.supplier_email}?subject=${encodeURIComponent(`${screen.name} content: ${matchTitle}, ${when}`)}&body=${encodeURIComponent(list.text)}`
                  : null
                return (
                  <div key={screen.id} className="flex flex-col gap-3 p-4 lg:[&:nth-child(n+3)]:border-t">
                    <div className="flex items-baseline justify-between gap-2">
                      <h3 className="text-sm font-semibold uppercase tracking-wide">{screen.name}</h3>
                      <span className="text-xs text-muted-foreground">
                        {mine.length} {mine.length === 1 ? "line" : "lines"}
                        {list.unchecked ? ` · ${list.unchecked} to check` : ""}
                      </span>
                    </div>
                    <ScreenColumn items={mine} sources={sources} />
                    <details className="text-sm">
                      <summary className="cursor-pointer text-muted-foreground hover:text-foreground">
                        Add a line to {screen.name}
                      </summary>
                      <div className="pt-2">
                        <ActionForm action={addSheetItem.bind(null, id)} submitLabel="Add as new" resetOnSuccess>
                          <input type="hidden" name="screen_id" value={screen.id} />
                          <div className="flex flex-col gap-2 sm:flex-row">
                            <Field label="From">
                              <select name="source_id" className={selectClass}>
                                {sources.map((s) => (
                                  <option key={s.id} value={s.id}>
                                    {s.name}
                                  </option>
                                ))}
                                <option value="">Other</option>
                              </select>
                            </Field>
                            <Field label="Group (optional)">
                              <input name="subgroup" placeholder="e.g. League betting partner" className={inputClass} />
                            </Field>
                          </div>
                          <Field label="Content">
                            <input name="title" required placeholder="e.g. Season ticket campaign v3" className={inputClass} />
                          </Field>
                        </ActionForm>
                      </div>
                    </details>
                    <details className="text-sm">
                      <summary className="cursor-pointer text-muted-foreground hover:text-foreground">
                        Content list for {screen.supplier_name ?? "the supplier"}
                      </summary>
                      <div className="flex flex-col gap-2 pt-2">
                        <pre className="max-h-64 overflow-auto whitespace-pre-wrap rounded-lg border bg-muted/40 p-3 text-xs">{list.text}</pre>
                        {list.unchecked > 0 && (
                          <p className="text-xs text-amber-700">
                            {list.unchecked === 1 ? "1 line isn't" : `${list.unchecked} lines aren't`} checked yet. You may want to wait before
                            sending.
                          </p>
                        )}
                        <div className="flex flex-wrap gap-2">
                          <CopyTextButton text={list.text} label="Copy list" />
                          {mailto && (
                            <a href={mailto} className={buttonVariants({ variant: "outline", size: "sm" })}>
                              <Mail /> Draft email to {screen.supplier_name ?? screen.supplier_email}
                            </a>
                          )}
                        </div>
                      </div>
                    </details>
                  </div>
                )
              })}
            </div>
          </Section>

          <Section title="Checklist" description="Starts from your template on every match. Add one-off tasks for this match below." flush>
            {checklist.length ? (
              <ul className="divide-y">
                {checklist.map((c) => {
                  const screen = screens.find((s) => s.id === c.screen_id)
                  return (
                    <li key={c.id} className="flex items-center gap-3 px-4 py-2.5">
                      <form action={toggleChecklist.bind(null, c.id)}>
                        <button
                          type="submit"
                          aria-label={c.done_at ? `Mark "${c.title}" as not done` : `Mark "${c.title}" as done`}
                          className={`flex size-4 items-center justify-center rounded border ${c.done_at ? "border-primary bg-primary text-primary-foreground" : "border-input bg-background"}`}
                        >
                          {c.done_at && <Check className="size-3" />}
                        </button>
                      </form>
                      <span className={`flex-1 text-sm ${c.done_at ? "text-muted-foreground line-through" : ""}`}>{c.title}</span>
                      {screen && !c.done_at && <span className="text-xs text-muted-foreground">use the {screen.name} content list</span>}
                      {c.done_at && <span className="text-xs text-muted-foreground">{c.done_by}</span>}
                    </li>
                  )
                })}
              </ul>
            ) : (
              <Empty>No checklist yet. Add your usual tasks in matchday setup.</Empty>
            )}
            <div className="border-t px-4 py-3">
              <ActionForm action={addChecklistItem.bind(null, id)} submitLabel="Add task" resetOnSuccess className="flex flex-col gap-2 sm:flex-row sm:items-end">
                <input name="title" required placeholder="e.g. Half-time activation: confirm contestants" aria-label="New task" className={inputClass} />
              </ActionForm>
            </div>
          </Section>

          <p className="text-xs text-muted-foreground">
            Groups: {sources.map((s) => `${s.name} (${SOURCE_KIND_LABELS[s.kind]})`).join(", ") || "none"}.{" "}
            <Link href="/matchday-packs" className="underline">
              Change screens, groups and the checklist
            </Link>
          </p>
        </>
      )}

      {fixture.sheet_notes && (
        <Section title="Notes">
          <p className="whitespace-pre-wrap text-sm">{fixture.sheet_notes}</p>
        </Section>
      )}
    </div>
  )
}
