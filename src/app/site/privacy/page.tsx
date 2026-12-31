import type { Metadata } from "next"

export const metadata: Metadata = { title: { absolute: "Privacy · Starko" } }

// DRAFT. The parts in [brackets] must be filled in before the site goes live on a public domain.
export default function PrivacyPage() {
  return (
    <main className="mx-auto w-full max-w-[68ch] px-5 py-12 leading-relaxed sm:px-8">
      <a href="/site" className="text-sm text-[var(--ink-soft)] underline underline-offset-2">Back to Starko</a>
      <h1 className="mt-6 text-[2.5rem] leading-none font-extrabold [font-stretch:75%]">Privacy</h1>
      <p className="mt-2 text-sm text-[var(--ink-soft)]">Last updated [date]</p>

      <div className="mt-8 space-y-6 [&_h2]:text-xl [&_h2]:font-bold [&_h2]:[font-stretch:80%] [&_p]:mt-2 [&_p]:text-[var(--ink-soft)]">
        <section>
          <h2>Who we are</h2>
          <p>This website is run by [legal name of the business], [address]. You can contact us about your data at [email address].</p>
        </section>
        <section>
          <h2>What we collect on this website</h2>
          <p>When you request a demo we collect your name, work email, club, role, country and anything you write in the message box. We use it only to reply to you and arrange the demo.</p>
          <p>This website sets no tracking or advertising cookies.</p>
        </section>
        <section>
          <h2>Why we’re allowed to use it</h2>
          <p>We rely on legitimate interest: you’ve asked us to get in touch, and we only use your details for that.</p>
        </section>
        <section>
          <h2>Where it’s stored and who sees it</h2>
          <p>Your request is stored with Supabase in London and the website is served by Vercel. Notification emails are sent through Resend. These companies process the data for us and can’t use it for anything else.</p>
        </section>
        <section>
          <h2>How long we keep it</h2>
          <p>We delete demo requests 12 months after our last contact with you, unless you become a customer.</p>
        </section>
        <section>
          <h2>Your rights</h2>
          <p>You can ask to see, correct or delete your details at any time by emailing [email address]. If you’re unhappy with how we’ve handled your data you can complain to the Information Commissioner’s Office (ico.org.uk) or your local data protection authority.</p>
        </section>
        <section>
          <h2>Clubs using Starko</h2>
          <p>Data that clubs put into the Starko app is covered by the data processing agreement each club signs with us. The club decides what goes in and stays in control of it.</p>
        </section>
      </div>
    </main>
  )
}
