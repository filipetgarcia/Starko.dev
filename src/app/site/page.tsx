import { DemoForm } from "./demo-form"
import { FixtureDemo } from "./fixture-demo"

const wrap = "mx-auto w-full max-w-[1120px] px-5 sm:px-8"
const h2 = "text-[2rem] leading-[1.05] font-extrabold tracking-[-0.01em] [font-stretch:75%] sm:text-[2.5rem]"
const panel = "rounded-lg border border-[var(--line)] bg-white text-sm"

function Row({ title, body, children }: { title: string; body: string; children: React.ReactNode }) {
  return (
    <div className="grid items-start gap-6 border-t border-[var(--line)] py-10 md:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] md:gap-12">
      <div className="max-w-[38ch]">
        <h3 className="text-2xl font-bold leading-tight [font-stretch:80%]">{title}</h3>
        <p className="mt-3 leading-relaxed text-[var(--ink-soft)]">{body}</p>
      </div>
      {children}
    </div>
  )
}

function Pill({ children, tone = "grey" }: { children: React.ReactNode; tone?: "grey" | "green" | "amber" }) {
  const tones = {
    grey: "bg-[#EEF1F0] text-[var(--ink-soft)]",
    green: "bg-[#E1F0E6] text-[#24613A]",
    amber: "bg-[#FBF0CF] text-[var(--amber-ink)]",
  }
  return <span className={`shrink-0 rounded-md px-2 py-0.5 text-xs font-medium ${tones[tone]}`}>{children}</span>
}

export default function SitePage() {
  return (
    <>
      <header className={`${wrap} flex items-center justify-between py-5`}>
        <a href="/site" className="flex items-center gap-2 font-extrabold [font-stretch:75%] text-xl">
          <span aria-hidden className="grid size-7 place-items-center rounded-md bg-[var(--teal)] text-sm text-white">S</span>
          Starko
        </a>
        <a href="#demo" className="rounded-lg border border-[var(--ink)] px-3.5 py-1.5 text-sm font-semibold hover:bg-[var(--ink)] hover:text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--teal)]">
          Request a demo
        </a>
      </header>

      <main>
        <section className={`${wrap} grid items-center gap-10 pt-10 pb-16 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] lg:pt-16 lg:pb-24`}>
          <div>
            <h1 className="text-[3rem] leading-[0.95] font-extrabold tracking-[-0.015em] [font-stretch:68%] sm:text-[4.25rem]">
              Every sponsor promise, delivered and proven.
            </h1>
            <p className="mt-6 max-w-[52ch] text-lg leading-relaxed text-[var(--ink-soft)]">
              Starko runs the commercial side of a sports club. Contracts turn into a list of what each partner is owed, partners send artwork and ticket requests through their own page, and when a match moves, everything tied to it moves too.
            </p>
            <div className="mt-8 flex flex-wrap items-center gap-4">
              <a href="#demo" className="rounded-lg bg-[var(--teal)] px-5 py-2.5 font-semibold text-white hover:bg-[var(--teal-dark)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--teal)]">
                Request a demo
              </a>
              <span className="text-sm text-[var(--ink-soft)]">For clubs in any sport, in any league.</span>
            </div>
          </div>
          <FixtureDemo />
        </section>

        <section className={`${wrap} pb-16`}>
          <h2 className={h2}>The admin that takes your week, done for you.</h2>

          <div className="mt-8">
            <Row
              title="Partners help themselves"
              body="Each partner gets their own page. They see what’s left of their tickets and hospitality, ask for seats, upload artwork and add guest names before the deadline. No more chasing by email."
            >
              <div className={panel}>
                <div className="border-b border-[var(--line)] px-4 py-3">
                  <p className="font-semibold">Kestrel Motors</p>
                  <p className="text-[var(--ink-soft)]">Your 2026/27 season with Riverside FC</p>
                </div>
                <div className="flex items-center justify-between gap-3 border-b border-[var(--line)] px-4 py-3">
                  <div>
                    <p className="font-medium">Matchday tickets</p>
                    <p className="text-[var(--ink-soft)]">20 of 30 left</p>
                  </div>
                  <span className="rounded-md bg-[var(--teal)] px-2.5 py-1 text-xs font-semibold text-white">Request tickets</span>
                </div>
                <div className="flex items-center justify-between gap-3 px-4 py-3">
                  <div>
                    <p className="font-medium">Concourse car display sign</p>
                    <p className="text-[var(--ink-soft)]">Artwork needed by Wed 13 Jan</p>
                  </div>
                  <Pill tone="amber">Upload artwork</Pill>
                </div>
              </div>
            </Row>

            <Row
              title="Emails become tasks"
              body="Forward a partner’s email and Starko works out what they want. A ticket request lands ready to confirm, against the right match and the right allocation."
            >
              <div className={panel}>
                <div className="border-b border-[var(--line)] px-4 py-3">
                  <p className="text-[var(--ink-soft)]">From Dev Patel, Kestrel Motors</p>
                  <p className="mt-1">“Hi, could we get 6 tickets for the Holloway game? Names to follow. Thanks, Dev”</p>
                </div>
                <div className="flex items-center justify-between gap-3 bg-[#F6F8F7] px-4 py-3">
                  <div>
                    <p className="font-medium">6 × Matchday tickets, vs Holloway Town</p>
                    <p className="text-[var(--ink-soft)]">Ticket request for Kestrel Motors · 20 left this season</p>
                  </div>
                  <span className="rounded-md bg-[var(--teal)] px-2.5 py-1 text-xs font-semibold text-white">Confirm</span>
                </div>
              </div>
            </Row>

            <Row
              title="Proof partners sign off"
              body="Photos and playout logs go to the partner as they happen. They sign them off in one click, so the end-of-season report writes itself and nobody argues about what was delivered."
            >
              <ul className={`${panel} divide-y divide-[var(--line)]`}>
                {[
                  ["LED rotation, 2 × 30 seconds", "Harbour Bank · vs Fenwick Borough", "Signed off", "green"],
                  ["Programme full-page advert", "Kestrel Motors · vs Fenwick Borough", "Signed off", "green"],
                  ["Matchday social post", "Northline Energy · vs Eastport Albion", "Awaiting partner", "grey"],
                ].map(([t, s, p, tone]) => (
                  <li key={t} className="flex items-center justify-between gap-3 px-4 py-3">
                    <div className="min-w-0">
                      <p className="font-medium">{t}</p>
                      <p className="text-[var(--ink-soft)]">{s}</p>
                    </div>
                    <Pill tone={tone as "green" | "grey"}>{p}</Pill>
                  </li>
                ))}
              </ul>
            </Row>

            <Row
              title="Renewals you see coming"
              body="Starko scores every partnership on what’s been delivered, how tickets are used and how active the partner is. Problems show up months before the renewal meeting, while there’s still time to fix them."
            >
              <div className={panel}>
                <div className="flex items-center justify-between gap-3 border-b border-[var(--line)] px-4 py-3">
                  <div>
                    <p className="font-semibold">Northline Energy</p>
                    <p className="text-[var(--ink-soft)]">Kit partner · contract ends 31 May</p>
                  </div>
                  <Pill tone="amber">Watch 65</Pill>
                </div>
                <ul className="space-y-1.5 px-4 py-3 text-[var(--ink-soft)]">
                  <li>3 deliverables overdue</li>
                  <li>1 proof queried by the partner</li>
                  <li>Renewal added to the pipeline, talks due in March</li>
                </ul>
              </div>
            </Row>
          </div>
        </section>

        <section className="border-y border-[var(--line)] bg-white">
          <div className={`${wrap} grid gap-10 py-16 md:grid-cols-2 md:gap-16`}>
            <div>
              <h2 className={h2}>Made for clubs without an enterprise budget.</h2>
              <p className="mt-4 max-w-[52ch] leading-relaxed text-[var(--ink-soft)]">
                The big platforms are built for top-flight clubs with a team to set them up. Starko is quick to start: import your partners and fixtures from the spreadsheets you already keep.
              </p>
            </div>
            <dl className="grid gap-6 self-end">
              <div>
                <dt className="font-semibold">Your currency and time zone</dt>
                <dd className="mt-1 text-[var(--ink-soft)]">Pounds, euros, koruna, złoty and more, with kick-offs in your local time.</dd>
              </div>
              <div>
                <dt className="font-semibold">Files stay where they are</dt>
                <dd className="mt-1 text-[var(--ink-soft)]">Link artwork from SharePoint, OneDrive, Google Drive or Dropbox instead of uploading it again.</dd>
              </div>
              <div>
                <dt className="font-semibold">Contracts that do the planning</dt>
                <dd className="mt-1 text-[var(--ink-soft)]">Enter the rights once and Starko creates every deliverable and allocation for the season.</dd>
              </div>
            </dl>
          </div>
        </section>

        <section className={`${wrap} py-16`}>
          <h2 className={h2}>Your partners’ data stays safe.</h2>
          <ul className="mt-8 grid gap-x-12 gap-y-5 text-[var(--ink-soft)] sm:grid-cols-2">
            <li><span className="font-semibold text-[var(--ink)]">Hosted in London.</span> Your data is stored in UK data centres.</li>
            <li><span className="font-semibold text-[var(--ink)]">Invite-only accounts.</span> Strong passwords, Microsoft sign-in and two-step sign-in.</li>
            <li><span className="font-semibold text-[var(--ink)]">Each club kept apart.</span> The database itself stops one club from seeing another’s data.</li>
            <li><span className="font-semibold text-[var(--ink)]">Every change recorded.</span> An activity log shows who changed what, and when.</li>
            <li><span className="font-semibold text-[var(--ink)]">Roles for your team.</span> Decide who can edit and who can only view.</li>
            <li><span className="font-semibold text-[var(--ink)]">Your data stays yours.</span> The club owns it, and we delete it whenever you ask.</li>
          </ul>
        </section>

        <section id="demo" className="scroll-mt-6 border-t border-[var(--line)] bg-[#E3E9E7]">
          <div className={`${wrap} grid gap-10 py-16 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] lg:gap-16`}>
            <div>
              <h2 className={h2}>See it with your own club’s partners.</h2>
              <p className="mt-4 max-w-[42ch] leading-relaxed text-[var(--ink-soft)]">
                Tell us a little about your club and we’ll book a 30-minute demo, set up with partners and fixtures like yours.
              </p>
            </div>
            <DemoForm />
          </div>
        </section>
      </main>

      <footer className={`${wrap} flex flex-wrap items-center justify-between gap-4 py-8 text-sm text-[var(--ink-soft)]`}>
        <p>Starko, commercial operations for sports clubs</p>
        <a href="/site/privacy" className="underline underline-offset-2">Privacy</a>
      </footer>
    </>
  )
}
