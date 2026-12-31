import type { Metadata } from "next"
import Link from "next/link"

import { terms } from "@/lib/sport"
import { ActionForm, Field } from "@/components/action-form"
import { Empty, PageHeader, Section, inputClass, selectClass } from "@/components/page-header"
import { Badge } from "@/components/ui/badge"
import { buttonVariants } from "@/components/ui/button"
import { fmtDateTime, relativeDue } from "@/lib/format"
import { toUkInput } from "@/lib/form-values"
import { createAdminClient } from "@/lib/supabase/admin"
import { getWorkspace } from "@/lib/workspace"
import { createFixture, deleteFixture, updateFixture } from "./actions"
import { requestTz, TIMEZONES } from "@/lib/tz"

export const metadata: Metadata = { title: "Fixtures" }

type Fixture = {
  id: string
  opponent: string
  competition: string | null
  kickoff: string
  is_home: boolean
  obligations: { status: string }[]
  activations: { id: string }[]
}

// "UK time", "Czechia time": which zone the times on this page are in.
const zoneName = () => `${(TIMEZONES.find(([z]) => z === requestTz())?.[1] ?? "UK").split(" (")[0]} time`

function FixtureFields({ f }: { f?: Fixture }) {
  return (
    <div className="grid gap-2 sm:grid-cols-[1.4fr_1fr_1.2fr_110px]">
      <Field label="Opponent">
        <input name="opponent" required defaultValue={f?.opponent} placeholder="e.g. Eastport Albion" className={inputClass} />
      </Field>
      <Field label="Competition">
        <input name="competition" defaultValue={f?.competition ?? ""} placeholder="League, Cup…" className={inputClass} />
      </Field>
      <Field label={`${terms().kickoff} (${zoneName()})`}>
        <input name="kickoff" type="datetime-local" required defaultValue={f ? toUkInput(f.kickoff) : undefined} className={inputClass} />
      </Field>
      <Field label="Venue">
        <select name="is_home" defaultValue={f && !f.is_home ? "away" : "home"} className={selectClass}>
          <option value="home">Home</option>
          <option value="away">Away</option>
        </select>
      </Field>
    </div>
  )
}

export default async function FixturesPage() {
  const workspace = await getWorkspace()
  const [{ data, error }, { data: changes }] = await Promise.all([
    createAdminClient()
      .from("fixtures")
      .select("id, opponent, competition, kickoff, is_home, obligations(status), activations(id)")
      .eq("organisation_id", workspace.organisation!.id)
      .order("kickoff"),
    createAdminClient()
      .from("fixture_changes")
      .select("fixture_id, old_kickoff, created_at")
      .eq("organisation_id", workspace.organisation!.id)
      .order("created_at", { ascending: true }),
  ])
  if (error) throw new Error(error.message)
  // The original kick-off of each moved match (its first recorded time).
  const originalKickoff = new Map<string, string>()
  for (const c of changes ?? []) if (!originalKickoff.has(c.fixture_id)) originalKickoff.set(c.fixture_id, c.old_kickoff)

  const all = (data ?? []) as unknown as Fixture[]
  const now = new Date().toISOString()
  const upcoming = all.filter((f) => f.kickoff >= now)
  const past = all.filter((f) => f.kickoff < now).reverse()

  const row = (f: Fixture) => {
    const open = f.obligations.filter((o) => o.status !== "delivered").length
    return (
      <li key={f.id}>
        <details className="group">
          <summary className="flex cursor-pointer list-none items-center gap-4 px-4 py-3 hover:bg-muted/50">
            <div className="min-w-0 flex-1">
              <p className="text-sm font-medium">
                {f.is_home ? "vs" : "at"} {f.opponent}
              </p>
              <p className="text-xs text-muted-foreground">
                {fmtDateTime(f.kickoff)} · {relativeDue(f.kickoff.slice(0, 10))}
                {f.competition ? ` · ${f.competition}` : ""}
              </p>
              {originalKickoff.has(f.id) && originalKickoff.get(f.id) !== f.kickoff && (
                <p className="mt-0.5 text-xs font-medium text-amber-700">Moved from {fmtDateTime(originalKickoff.get(f.id)!)}</p>
              )}
            </div>
            <span className="hidden text-xs text-muted-foreground sm:inline">
              {f.obligations.length} {f.obligations.length === 1 ? "deliverable" : "deliverables"} · {f.activations.length} {f.activations.length === 1 ? "activation" : "activations"}
            </span>
            {open > 0 ? <Badge variant="secondary">{open} open</Badge> : f.obligations.length ? <Badge variant="outline">All delivered</Badge> : null}
            <Link href={`/fixtures/${f.id}`} className="text-xs font-medium text-primary hover:underline">
              Sheet
            </Link>
            <span className="text-xs text-muted-foreground group-open:hidden">Edit</span>
          </summary>
          <div className="flex flex-col gap-3 border-t bg-muted/20 px-4 py-4">
            <ActionForm action={updateFixture.bind(null, f.id)}>
              <FixtureFields f={f} />
            </ActionForm>
            <div className="flex flex-wrap items-center gap-2 border-t pt-3">
              <Link href={`/fixtures/${f.id}`} className={buttonVariants({ size: "sm" })}>
                {terms().matchday} sheet
              </Link>
              <Link href={`/obligations?fixture=${f.id}`} className={buttonVariants({ variant: "outline", size: "sm" })}>
                Deliverables for this {terms().match}
              </Link>
              <ActionForm action={deleteFixture.bind(null, f.id)} submitLabel={`Delete ${terms().match}`} variant="outline" className="flex items-center gap-2">
                {null}
              </ActionForm>
            </div>
          </div>
        </details>
      </li>
    )
  }

  return (
    <div className="flex flex-col gap-6">
      <PageHeader title="Fixtures" description={`Every ${terms().match}, and the deliverables and activations tied to it. Times are in ${zoneName()}.`} />

      <Section title={`Add a ${terms().match}`}>
        <ActionForm action={createFixture} submitLabel={`Add ${terms().match}`} resetOnSuccess>
          <FixtureFields />
        </ActionForm>
      </Section>

      <Section title="Upcoming" description={`${upcoming.length} ${upcoming.length === 1 ? terms().match : terms().matches}`} flush>
        {upcoming.length === 0 && <Empty>No upcoming {terms().matches}. Add one above.</Empty>}
        <ul className="divide-y">{upcoming.map(row)}</ul>
      </Section>

      {past.length > 0 && (
        <Section title="Played" description={`${past.length} ${past.length === 1 ? terms().match : terms().matches}`} flush>
          <ul className="divide-y">{past.map(row)}</ul>
        </Section>
      )}
    </div>
  )
}
