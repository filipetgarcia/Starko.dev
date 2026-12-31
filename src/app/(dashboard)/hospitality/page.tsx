import type { Metadata } from "next"
import Link from "next/link"
import { terms } from "@/lib/sport"
import { Printer } from "lucide-react"

import { ActionForm } from "@/components/action-form"
import { GuestRow } from "@/components/guest-row"
import { Empty, PageHeader, Section, Stat, textareaClass } from "@/components/page-header"
import { buttonVariants } from "@/components/ui/button"
import { fmtDateTime, fmtDay } from "@/lib/format"
import { cutoffFor, getGuestList, matchWindow } from "@/lib/hospitality"
import { createAdminClient } from "@/lib/supabase/admin"
import { getWorkspace } from "@/lib/workspace"

import { addGuests, removeGuest, toggleCheckIn } from "./actions"

export const metadata: Metadata = { title: "Hospitality" }

export default async function HospitalityPage({ searchParams }: PageProps<"/hospitality">) {
  const { fixture: picked } = await searchParams
  const workspace = await getWorkspace()
  const org = workspace.organisation!.id
  const supabase = createAdminClient()
  const { since, now, currentFrom } = matchWindow()
  const [{ data: fixtures }, { data: orgRow }] = await Promise.all([
    supabase
      .from("fixtures")
      .select("id, opponent, kickoff, competition")
      .eq("organisation_id", org)
      .eq("is_home", true)
      .gte("kickoff", since)
      .order("kickoff")
      .limit(20),
    supabase.from("organisations").select("guest_cutoff_hours").eq("id", org).single(),
  ])
  const list = fixtures ?? []
  const fixture =
    list.find((f) => f.id === picked) ??
    // Default to today's or the next match (still the current one until a few hours after the start).
    list.find((f) => f.kickoff >= currentFrom) ??
    list[list.length - 1]

  if (!fixture) {
    return (
      <div className="flex flex-col gap-6">
        <PageHeader title="Hospitality" description={`Guest lists for every home ${terms().match}, filled in by partners from their hub.`} />
        <div className="rounded-xl border bg-card">
          <Empty>No home {terms().matches} coming up. Add fixtures first.</Empty>
        </div>
      </div>
    )
  }

  const data = await getGuestList(org, fixture.id)
  const cutoff = cutoffFor(fixture.kickoff, orgRow?.guest_cutoff_hours ?? 48)
  const missing = data.groups.filter((g) => g.guests.length < g.places)

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Hospitality"
        description={`Partners name their guests in their hub. You see one list per ${terms().match} and check people in on the door.`}
        actions={
          <Link href={`/print/guests/${fixture.id}`} target="_blank" className={buttonVariants({ variant: "outline", size: "sm" })}>
            <Printer /> Print list
          </Link>
        }
      />

      <div className="-mx-4 flex gap-1.5 overflow-x-auto px-4 pb-1 md:mx-0 md:flex-wrap md:px-0">
        {list.map((f) => (
          <Link
            key={f.id}
            href={`/hospitality?fixture=${f.id}`}
            scroll={false}
            className={`shrink-0 rounded-full border px-3 py-1 text-xs ${f.id === fixture.id ? "border-foreground bg-foreground text-background" : f.kickoff < now ? "bg-card text-muted-foreground hover:bg-muted" : "bg-card hover:bg-muted"}`}
          >
            vs {f.opponent} · {fmtDay(f.kickoff)}
          </Link>
        ))}
      </div>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Stat label="Seats taken" value={data.seats} detail={`${data.groups.length} partner bookings`} />
        <Stat label="Guests named" value={`${data.named}/${data.seats}`} detail={missing.length ? `${missing.length} bookings still to name` : "Everyone named"} />
        <Stat label="Checked in" value={data.checkedIn} detail={data.named ? `${Math.round((data.checkedIn / data.named) * 100)}% of named guests` : "Opens on the day"} />
        <Stat
          label="Dietary needs"
          value={data.dietary.reduce((n, [, c]) => n + c, 0)}
          detail={data.dietary.length ? data.dietary.slice(0, 3).map(([d, c]) => `${c} ${d}`).join(", ") : "None given"}
        />
      </div>

      <p className="text-sm text-muted-foreground">
        Partners can change names until <span className="font-medium text-foreground">{fmtDateTime(cutoff.toISOString())}</span>
        {cutoff.toISOString() < now ? " (closed; your team can still edit)." : "."}
      </p>

      {missing.length > 0 && cutoff.toISOString() > now && (
        <Section title="Still to name" description="A nudge to the partner contact, ready to send." flush>
          <ul className="divide-y">
            {missing.map((g) => (
              <li key={g.requestId} className="flex items-center gap-3 px-4 py-2.5 text-sm">
                <span className="min-w-0 flex-1 truncate">
                  {g.partnerName} · {g.places - g.guests.length} of {g.places} places unnamed ({g.quantity} × {g.label})
                </span>
                {g.contactEmail ? (
                  <a
                    className="text-xs underline"
                    href={`mailto:${g.contactEmail}?subject=${encodeURIComponent(`Guest names for ${fixture.opponent}, ${fmtDay(fixture.kickoff)}`)}&body=${encodeURIComponent(
                      `Hi ${g.contactName?.split(" ")[0] ?? ""},\n\nCould you add the names for your ${g.label.toLowerCase()} for ${fixture.opponent} (${fmtDay(fixture.kickoff)}) in your partner hub by ${fmtDateTime(cutoff.toISOString())}? Any dietary needs too.\n\nThanks,\n${workspace.displayName}`
                    )}`}
                  >
                    Remind
                  </a>
                ) : (
                  <span className="text-xs text-muted-foreground">No contact email</span>
                )}
              </li>
            ))}
          </ul>
        </Section>
      )}

      {data.groups.length ? (
        data.groups.map((g) => (
          <Section
            key={g.requestId}
            title={g.partnerName}
            description={`${g.quantity} × ${g.label}${g.status === "requested" ? " · request not confirmed yet" : ""} · ${g.guests.length} of ${g.places} named${g.guests.length > g.places ? ` (${g.guests.length - g.places} over)` : ""}`}
            flush
          >
            {g.guests.length > 0 && (
              <ul className="divide-y">
                {g.guests.map((guest) => (
                  <GuestRow
                    key={guest.id}
                    name={guest.name}
                    detail={[guest.email, guest.added_by === "club" ? "added by club" : null].filter(Boolean).join(" · ") || null}
                    dietary={guest.dietary}
                    checkedIn={!!guest.checked_in_at}
                    toggle={toggleCheckIn.bind(null, guest.id)}
                    remove={removeGuest.bind(null, guest.id)}
                  />
                ))}
              </ul>
            )}
            <details className={g.guests.length ? "border-t" : ""}>
              <summary className="cursor-pointer px-4 py-2.5 text-xs text-muted-foreground">Add names</summary>
              <div className="px-4 pb-3">
                <ActionForm action={addGuests.bind(null, g.requestId)} submitLabel="Add" resetOnSuccess>
                  <textarea
                    name="names"
                    rows={3}
                    placeholder={"One per line, e.g.\nJana Nováková, vegetarian\nTom Hale, tom@example.com"}
                    className={textareaClass}
                  />
                </ActionForm>
              </div>
            </details>
          </Section>
        ))
      ) : (
        <div className="rounded-xl border bg-card">
          <Empty>No ticket or hospitality bookings for this {terms().match} yet.</Empty>
        </div>
      )}
    </div>
  )
}
