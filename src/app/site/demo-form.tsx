"use client"

import { useActionState } from "react"

import { requestDemo, type DemoState } from "./actions"

const field =
  "mt-1 block w-full rounded-lg border border-[var(--line)] bg-white px-3 py-2 text-base text-[var(--ink)] placeholder:text-[#8A949D] focus-visible:border-[var(--teal)] focus-visible:outline-2 focus-visible:outline-offset-0 focus-visible:outline-[var(--teal)]/30"

export function DemoForm() {
  const [state, action, pending] = useActionState<DemoState, FormData>(requestDemo, null)

  if (state?.ok) {
    return (
      <div role="status" className="rounded-xl border border-[var(--line)] bg-white p-6">
        <p className="text-xl font-bold [font-stretch:80%]">{state.message}</p>
        <p className="mt-2 text-[var(--ink-soft)]">We’ll set up a demo club with partners like yours, so you can see your own season in it.</p>
      </div>
    )
  }

  return (
    <form action={action} className="grid gap-4 rounded-xl border border-[var(--line)] bg-white p-6 sm:grid-cols-2">
      <label className="text-sm font-medium">
        Your name
        <input name="name" required autoComplete="name" className={field} />
      </label>
      <label className="text-sm font-medium">
        Work email
        <input name="email" type="email" required autoComplete="email" className={field} />
      </label>
      <label className="text-sm font-medium">
        Club or organisation
        <input name="club" required autoComplete="organization" className={field} />
      </label>
      <label className="text-sm font-medium">
        Your role
        <input name="role" autoComplete="organization-title" placeholder="e.g. Head of partnerships" className={field} />
      </label>
      <label className="text-sm font-medium sm:col-span-2">
        Country
        <input name="country" autoComplete="country-name" className={field} />
      </label>
      <label className="text-sm font-medium sm:col-span-2">
        Anything we should know
        <textarea name="message" rows={3} placeholder="How many partners you look after, what you use today" className={field} />
      </label>
      {/* Left empty by people; bots fill it in. */}
      <div aria-hidden="true" className="absolute -left-[9999px] h-0 w-0 overflow-hidden">
        <label>
          Website
          <input name="website" tabIndex={-1} autoComplete="off" />
        </label>
      </div>
      <div className="flex flex-wrap items-center gap-4 sm:col-span-2">
        <button
          type="submit"
          disabled={pending}
          className="rounded-lg bg-[var(--teal)] px-5 py-2.5 font-semibold text-white hover:bg-[var(--teal-dark)] disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--teal)]"
        >
          {pending ? "Sending…" : "Request a demo"}
        </button>
        {state && !state.ok && (
          <p role="alert" className="text-sm text-[#A23B2A]">
            {state.message}
          </p>
        )}
        <p className="text-sm text-[var(--ink-soft)]">
          We use these details only to reply to you. <a href="/site/privacy" className="underline underline-offset-2">Privacy</a>
        </p>
      </div>
    </form>
  )
}
