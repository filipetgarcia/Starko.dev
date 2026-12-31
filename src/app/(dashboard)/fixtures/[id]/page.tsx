import type { Metadata } from "next"
import Link from "next/link"
import { terms } from "@/lib/sport"
import { notFound } from "next/navigation"
import { ArrowLeft, Mail, Printer } from "lucide-react"

import { ActionForm, Field } from "@/components/action-form"
import { CopyTextButton } from "@/components/copy-text-button"
import { ChecklistRow, SheetItemRow } from "@/components/sheet-rows"
import { Empty, inputClass, PageHeader, Section, Stat, selectClass, textareaClass } from "@/components/page-header"
import { buttonVariants } from "@/components/ui/button"
import { fmtDateTime, relativeDue } from "@/lib/format"
import { SOURCE_KIND_LABELS, supplierList, type ChecklistItem, type Screen, type SheetItem, type Source } from "@/lib/matchday"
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

function ItemRow({ item }: { item: SheetItem }) {
  return (
    <SheetItemRow
      title={item.title}
      note={item.note}
      state={item.state}
      checked={Boolean(item.checked_at)}
      deliverable={item.obligation ? (item.obligation.status === "delivered" ? "delivered" : "deliverable") : null}
      toggle={toggleChecked.bind(null, item.id)}
      setState={setItemState.bind(null, item.id)}
      remove={deleteSheetItem.bind(null, item.id)}
    />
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
  // One database round trip for the whole page.
  const { data, error } = await createAdminClient().rpc("match_sheet", { p_org: org, p_fixture: id })
  if (error) throw new Error(error.message)
  const sheetData = data as {
    fixture: {
      id: string
      opponent: string
      competition: string | null
      kickoff: string
      is_home: boolean
      matchday_sponsor_id: string | null
      match_ball_sponsor_id: string | null
      sheet_notes: string | null
      sheet_started_at: string | null
    } | null
    screens: Screen[]
    sources: Source[]
    items: SheetItem[]
    checklist: ChecklistItem[]
    partners: { id: string; name: string }[]
    open_deliverables: number
  }
  const fixture = sheetData.fixture
  if (!fixture) notFound()
  const setup = { screens: sheetData.screens, sources: sheetData.sources }
  const sheet = { items: sheetData.items, checklist: sheetData.checklist }
  const partners = sheetData.partners
  const deliverables = sheetData.open_deliverables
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
        description={`${when} · ${terms().matchday} sponsor: ${partnerName(fixture.matchday_sponsor_id) ?? "none"} · Match ball: ${partnerName(fixture.match_ball_sponsor_id) ?? "none"}`}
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
          {terms().matchday} sponsor, match ball sponsor and notes
        </summary>
        <div className="border-t px-4 py-4">
          <ActionForm action={saveMatchDetails.bind(null, id)}>
            <div className="flex flex-col gap-2 sm:flex-row">
              {(["matchday_sponsor_id", "match_ball_sponsor_id"] as const).map((k) => (
                <Field key={k} label={k === "matchday_sponsor_id" ? `${terms().matchday} sponsor` : "Match ball sponsor"}>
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
        <Section title={`${terms().matchday} sheet`}>
          <p className="text-sm text-muted-foreground">
            Set up your screens first: LED, exterior screen, in-bowl and so on.{" "}
            <Link href="/matchday-packs" className="font-medium text-primary underline-offset-4 hover:underline">
              Go to {terms().matchday.toLowerCase()} setup
            </Link>
          </p>
        </Section>
      ) : !fixture.sheet_started_at ? (
        <Section title={`${terms().matchday} sheet`} description="What runs on every screen at this match, who it's from, what's new and what's coming off.">
          <div className="flex flex-col gap-3">
            <p className="text-sm text-muted-foreground">
              Starting the sheet copies everything still running from the last match, so you only mark what&apos;s changed. Partner
              deliverables for this match are added automatically, and the checklist starts from your template.
            </p>
            <ActionForm action={startMatchSheet.bind(null, id)} submitLabel={`Start the ${terms().matchday.toLowerCase()} sheet`} className="flex items-center gap-3">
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
                    <ChecklistRow
                      key={c.id}
                      title={c.title}
                      done={Boolean(c.done_at)}
                      doneBy={c.done_by}
                      hint={screen ? `use the ${screen.name} content list` : null}
                      toggle={toggleChecklist.bind(null, c.id)}
                    />
                  )
                })}
              </ul>
            ) : (
              <Empty>No checklist yet. Add your usual tasks in {terms().matchday.toLowerCase()} setup.</Empty>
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
