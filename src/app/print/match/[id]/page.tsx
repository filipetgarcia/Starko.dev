import type { Metadata } from "next"
import { Suspense } from "react"
import { notFound, redirect } from "next/navigation"

import { PrintButton } from "@/components/print-button"
import { fmtDateTime } from "@/lib/format"
import { getSetup, getSheet, type SheetItem, type Source } from "@/lib/matchday"
import { createAdminClient } from "@/lib/supabase/admin"
import { getWorkspace } from "@/lib/workspace"

export const metadata: Metadata = { title: "Matchday sheet", robots: { index: false, follow: false } }

export default function PrintMatchPage(props: PageProps<"/print/match/[id]">) {
  return (
    <Suspense fallback={<div className="p-8 text-sm text-muted-foreground">Loading…</div>}>
      <Content {...props} />
    </Suspense>
  )
}

const MARK = { new: "bg-yellow-200", removing: "bg-red-300", running: "" } as const

function Lines({ items, sources }: { items: SheetItem[]; sources: Source[] }) {
  const groups = [...[...sources].sort((a, b) => a.position - b.position).map((s) => ({ id: s.id, name: s.name })), { id: null, name: "Other" }]
    .map((g) => ({ ...g, items: items.filter((i) => (i.source_id ?? null) === g.id) }))
    .filter((g) => g.items.length)
  return (
    <>
      {groups.map((g) => (
        <div key={g.id ?? "other"} className="mb-3 break-inside-avoid">
          <p className="font-bold">{g.name}</p>
          {[...new Set(g.items.map((i) => i.subgroup ?? ""))].map((sg) => (
            <div key={sg} className={sg ? "ml-6" : "ml-3"}>
              {sg && <p className="font-semibold">{sg}</p>}
              <ul className={sg ? "ml-3" : ""}>
                {g.items
                  .filter((i) => (i.subgroup ?? "") === sg)
                  .map((i) => (
                    <li key={i.id}>
                      <span className={`${MARK[i.state]} ${i.checked_at ? "line-through" : ""}`}>
                        {i.checked_at ? "☒" : "☐"} {i.title}
                      </span>
                    </li>
                  ))}
              </ul>
            </div>
          ))}
        </div>
      ))}
    </>
  )
}

async function Content({ params }: PageProps<"/print/match/[id]">) {
  const workspace = await getWorkspace()
  if (!workspace.signedIn) redirect("/login")
  if (!workspace.organisation) notFound()
  const { id } = await params
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound()
  const org = workspace.organisation.id
  const supabase = createAdminClient()
  const { data: fixture } = await supabase
    .from("fixtures")
    .select("id, opponent, kickoff, is_home, sheet_notes, matchday_sponsor:partners!fixtures_matchday_sponsor_id_fkey(name), ball:partners!fixtures_match_ball_sponsor_id_fkey(name)")
    .eq("id", id)
    .eq("organisation_id", org)
    .maybeSingle()
  if (!fixture) notFound()
  const [{ screens, sources }, { items, checklist }] = await Promise.all([getSetup(org), getSheet(org, id)])
  const sponsor = (fixture.matchday_sponsor as unknown as { name: string } | null)?.name ?? "N/A"
  const ball = (fixture.ball as unknown as { name: string } | null)?.name ?? "N/A"
  const pairs: (typeof screens)[] = []
  for (let i = 0; i < screens.length; i += 2) pairs.push(screens.slice(i, i + 2))

  return (
    <div className="mx-auto max-w-4xl bg-white p-8 text-[13px] leading-snug text-black print:max-w-none print:p-0">
      <div className="mb-4 flex justify-end gap-2 print:hidden">
        <PrintButton />
      </div>
      <p className="text-center font-bold">{workspace.organisation.name}</p>
      <p className="mt-2">
        MATCH:{" "}
        <b>
          {workspace.organisation.name} {fixture.is_home ? "v" : "at"} {fixture.opponent} – {fmtDateTime(fixture.kickoff)}
        </b>
      </p>
      <p>MATCHDAY SPONSOR: {sponsor}</p>
      <p>MATCH BALL SPONSOR: {ball}</p>

      <p className="mt-5 font-bold">New Content</p>
      {pairs.map((pair, i) => (
        <table key={i} className="mt-2 w-full table-fixed border-collapse border border-black">
          <thead>
            <tr>
              {pair.map((s) => (
                <th key={s.id} className="border border-black px-2 py-1 text-left uppercase">
                  {s.name}
                </th>
              ))}
              {pair.length === 1 && <th className="border border-black" />}
            </tr>
          </thead>
          <tbody>
            <tr className="align-top">
              {pair.map((s) => (
                <td key={s.id} className="border border-black px-2 py-2">
                  <Lines items={items.filter((it) => it.screen_id === s.id)} sources={sources} />
                </td>
              ))}
              {pair.length === 1 && <td className="border border-black" />}
            </tr>
          </tbody>
        </table>
      ))}

      <div className="mt-4 flex gap-4 text-xs">
        <span>☒ struck through: received and checked</span>
        <span className="bg-yellow-200 px-1">new this match</span>
        <span className="bg-red-300 px-1">coming off</span>
      </div>

      <div className="mt-6 break-inside-avoid">
        <p className="font-bold">Check List</p>
        <ul className="mt-1">
          {checklist.map((c) => (
            <li key={c.id} className={c.done_at ? "line-through" : ""}>
              {c.done_at ? "☒" : "☐"} {c.title}
            </li>
          ))}
        </ul>
      </div>
      <div className="mt-6">
        <p className="font-bold">Notes:</p>
        <p className="whitespace-pre-wrap">{fixture.sheet_notes}</p>
      </div>
    </div>
  )
}
