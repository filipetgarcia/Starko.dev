import type { Metadata } from "next"
import { Suspense } from "react"
import { notFound, redirect } from "next/navigation"

import { PrintButton } from "@/components/print-button"
import { fmtDateTime } from "@/lib/format"
import { getGuestList } from "@/lib/hospitality"
import { createAdminClient } from "@/lib/supabase/admin"
import { getWorkspace } from "@/lib/workspace"

export const metadata: Metadata = { title: "Guest list", robots: { index: false, follow: false } }

export default function PrintGuestsPage(props: PageProps<"/print/guests/[id]">) {
  return (
    <Suspense fallback={<div className="p-8 text-sm text-muted-foreground">Loading…</div>}>
      <Content {...props} />
    </Suspense>
  )
}

async function Content({ params }: PageProps<"/print/guests/[id]">) {
  const workspace = await getWorkspace()
  if (!workspace.signedIn) redirect("/login")
  if (!workspace.organisation) notFound()
  const { id } = await params
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound()
  const org = workspace.organisation.id
  const { data: fixture } = await createAdminClient()
    .from("fixtures")
    .select("id, opponent, kickoff")
    .eq("id", id)
    .eq("organisation_id", org)
    .maybeSingle()
  if (!fixture) notFound()
  const data = await getGuestList(org, id)
  // The door works alphabetically by surname, not by partner.
  const surname = (n: string) => n.trim().split(/\s+/).slice(-1)[0].toLowerCase()
  const everyone = data.groups
    .flatMap((g) => g.guests.map((guest) => ({ ...guest, partner: g.partnerName, label: g.label })))
    .sort((a, b) => surname(a.name).localeCompare(surname(b.name)))

  return (
    <div className="mx-auto max-w-4xl bg-white p-8 text-[13px] leading-snug text-black print:max-w-none print:p-0">
      <div className="mb-4 flex justify-end gap-2 print:hidden">
        <PrintButton />
      </div>
      <p className="font-bold">{workspace.organisation.name}: guest list</p>
      <p>
        v {fixture.opponent} · {fmtDateTime(fixture.kickoff)} · {data.named} named of {data.seats} seats
      </p>
      {data.dietary.length > 0 && <p className="mt-1">Dietary: {data.dietary.map(([d, c]) => `${c} × ${d}`).join(", ")}</p>}
      <table className="mt-4 w-full border-collapse">
        <thead>
          <tr className="border-b-2 border-black text-left">
            <th className="w-8 py-1">✓</th>
            <th className="py-1">Name</th>
            <th className="py-1">Partner</th>
            <th className="py-1">Area</th>
            <th className="py-1">Dietary</th>
          </tr>
        </thead>
        <tbody>
          {everyone.map((g) => (
            <tr key={g.id} className="border-b border-neutral-300">
              <td className="py-1">{g.checked_in_at ? "☒" : "☐"}</td>
              <td className="py-1 font-medium">{g.name}</td>
              <td className="py-1">{g.partner}</td>
              <td className="py-1">{g.label}</td>
              <td className="py-1">{g.dietary ?? ""}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {data.groups.some((g) => g.guests.length < g.places) && (
        <>
          <p className="mt-6 font-bold">Seats not named yet</p>
          <ul>
            {data.groups
              .filter((g) => g.guests.length < g.places)
              .map((g) => (
                <li key={g.requestId}>
                  {g.partnerName}: {g.places - g.guests.length} unnamed ({g.label})
                </li>
              ))}
          </ul>
        </>
      )}
    </div>
  )
}
