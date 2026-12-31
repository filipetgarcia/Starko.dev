"use client"

import { startTransition, useActionState, useState } from "react"
import { CheckCircle2, CircleAlert, Loader2 } from "lucide-react"

import { inputClass, textareaClass } from "@/components/page-header"
import { Button } from "@/components/ui/button"
import type { ReplyState } from "./actions"

type Action = (prev: ReplyState, fd: FormData) => Promise<ReplyState>

function Result({ state }: { state: ReplyState }) {
  if (!state) return null
  return (
    <p className={`flex items-center gap-1.5 text-sm ${state.ok ? "text-emerald-700" : "text-red-700"}`}>
      {state.ok ? <CheckCircle2 className="size-4" /> : <CircleAlert className="size-4" />}
      {state.message}
    </p>
  )
}

function useForm(action: Action) {
  const [state, run, pending] = useActionState(action, null)
  const submit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    const fd = new FormData(e.currentTarget)
    startTransition(() => run(fd))
  }
  return { state, pending, submit }
}

export function ReplyForms({ accept, decline, question, company }: { accept: Action; decline: Action; question: Action; company: string }) {
  const [mode, setMode] = useState<"accept" | "question" | "decline">("accept")
  const a = useForm(accept)
  const q = useForm(question)
  const d = useForm(decline)
  if (a.state?.ok || d.state?.ok) return <Result state={a.state?.ok ? a.state : d.state} />

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap gap-1.5 print:hidden">
        {(
          [
            ["accept", "Accept"],
            ["question", "Ask a question"],
            ["decline", "Not for us"],
          ] as const
        ).map(([k, label]) => (
          <button
            key={k}
            type="button"
            onClick={() => setMode(k)}
            className={`rounded-full border px-3 py-1 text-sm ${mode === k ? "border-foreground bg-foreground text-background" : "bg-background hover:bg-muted"}`}
          >
            {label}
          </button>
        ))}
      </div>

      {mode === "accept" && (
        <form onSubmit={a.submit} className="flex flex-col gap-2">
          <input name="name" required placeholder="Your name" className={inputClass} />
          <textarea name="note" rows={2} placeholder="Anything to add (optional)" className={textareaClass} />
          <label className="flex items-start gap-2 text-sm">
            <input type="checkbox" name="confirm" className="mt-1" />
            <span>I accept this proposal in principle on behalf of {company}. The club will send a contract to sign.</span>
          </label>
          <div className="flex items-center gap-3">
            <Button type="submit" disabled={a.pending}>
              {a.pending && <Loader2 className="animate-spin" />} Accept proposal
            </Button>
            <Result state={a.state} />
          </div>
        </form>
      )}
      {mode === "question" && (
        <form onSubmit={q.submit} className="flex flex-col gap-2">
          <input name="name" required placeholder="Your name" className={inputClass} />
          <textarea name="note" rows={3} required placeholder="Your question" className={textareaClass} />
          <div className="flex items-center gap-3">
            <Button type="submit" variant="outline" disabled={q.pending}>
              {q.pending && <Loader2 className="animate-spin" />} Send question
            </Button>
            <Result state={q.state} />
          </div>
        </form>
      )}
      {mode === "decline" && (
        <form onSubmit={d.submit} className="flex flex-col gap-2">
          <input name="name" required placeholder="Your name" className={inputClass} />
          <textarea name="note" rows={2} placeholder="It helps us to know why (optional)" className={textareaClass} />
          <div className="flex items-center gap-3">
            <Button type="submit" variant="outline" disabled={d.pending}>
              {d.pending && <Loader2 className="animate-spin" />} Decline
            </Button>
            <Result state={d.state} />
          </div>
        </form>
      )}
    </div>
  )
}
