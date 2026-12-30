import type { Metadata } from "next"
import Link from "next/link"
import { notFound } from "next/navigation"
import { ArrowLeft, CheckCircle2, Mail, Sparkles, X } from "lucide-react"

import { CopyTextButton } from "@/components/copy-text-button"
import { Empty, Section, textareaClass } from "@/components/page-header"
import { Badge } from "@/components/ui/badge"
import { Button, buttonVariants } from "@/components/ui/button"
import { fmtDateTime, fmtDay } from "@/lib/format"
import { ACTION_LABELS, CATEGORY_LABELS } from "@/lib/inbox-labels"
import { createAdminClient } from "@/lib/supabase/admin"
import { getWorkspace } from "@/lib/workspace"
import { acceptAction, processMessage, saveDraft, setActionStatus, setMessageStatus } from "../actions"

export const metadata: Metadata = { title: "Email" }

type Message = {
  id: string
  from_name: string | null
  from_email: string
  subject: string
  body: string
  received_at: string
  status: "new" | "processed" | "done"
  category: string | null
  summary: string | null
  draft_reply: string | null
  processed_by: string | null
  partners: { id: string; name: string } | null
  inbox_actions: {
    id: string
    kind: string
    title: string
    detail: string | null
    due_date: string | null
    quantity: number | null
    status: "suggested" | "accepted" | "dismissed" | "done"
    fixtures: { opponent: string } | null
    created_at: string
  }[]
}

export default async function MessagePage({ params }: PageProps<"/inbox/[id]">) {
  const { id } = await params
  const workspace = await getWorkspace()
  const { data, error } = await createAdminClient()
    .from("inbox_messages")
    .select(
      "id, from_name, from_email, subject, body, received_at, status, category, summary, draft_reply, processed_by, partners(id, name), inbox_actions(id, kind, title, detail, due_date, quantity, status, created_at, fixtures(opponent))"
    )
    .eq("organisation_id", workspace.organisation!.id)
    .eq("id", id)
    .maybeSingle()
  if (error) throw new Error(error.message)
  if (!data) notFound()

  const m = data as unknown as Message
  const actions = [...m.inbox_actions].sort((a, b) => a.created_at.localeCompare(b.created_at))
  const draft = m.draft_reply ?? ""
  const mailto = `mailto:${m.from_email}?subject=${encodeURIComponent(`Re: ${m.subject}`)}&body=${encodeURIComponent(draft)}`

  return (
    <div className="flex flex-col gap-6">
      <Link href="/inbox" className="flex w-fit items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-4" /> Inbox
      </Link>

      <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            {m.category && <Badge variant="outline">{CATEGORY_LABELS[m.category] ?? m.category}</Badge>}
            {m.partners && (
              <Link href={`/partners/${m.partners.id}`} className="text-sm text-muted-foreground hover:underline">
                {m.partners.name}
              </Link>
            )}
          </div>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight">{m.subject}</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            {m.from_name ? `${m.from_name} <${m.from_email}>` : m.from_email} · {fmtDateTime(m.received_at)}
          </p>
        </div>
        <div className="flex gap-2">
          <form action={processMessage}>
            <input type="hidden" name="messageId" value={m.id} />
            <Button type="submit" variant="outline" size="sm">
              <Sparkles /> {m.status === "new" ? "Process" : "Re-run"}
            </Button>
          </form>
          <form action={setMessageStatus}>
            <input type="hidden" name="messageId" value={m.id} />
            <input type="hidden" name="status" value={m.status === "done" ? "processed" : "done"} />
            <Button type="submit" size="sm" variant={m.status === "done" ? "outline" : "default"}>
              <CheckCircle2 /> {m.status === "done" ? "Reopen" : "Mark done"}
            </Button>
          </form>
        </div>
      </div>

      <div className="grid gap-6 lg:grid-cols-[1fr_1fr]">
        <div className="flex flex-col gap-6">
          {m.summary && (
            <div className="rounded-xl border border-primary/20 bg-primary/5 px-4 py-3">
              <p className="flex items-center gap-1.5 text-xs font-medium text-primary">
                <Sparkles className="size-3.5" /> Summary
                <span className="font-normal text-muted-foreground">· {m.processed_by === "rules" ? "built-in rules" : m.processed_by}</span>
              </p>
              <p className="mt-1 text-sm">{m.summary}</p>
            </div>
          )}

          <Section title="Suggested actions" description="Accept to write it into Starko. Nothing happens until you do." flush>
            {actions.length === 0 && <Empty>{m.status === "new" ? "Process this email to get suggestions." : "No actions needed."}</Empty>}
            <ul className="divide-y">
              {actions.map((a) => {
                const meta = ACTION_LABELS[a.kind] ?? { label: a.kind, accept: "Accept" }
                return (
                  <li key={a.id} className="flex flex-col gap-2 px-4 py-3 sm:flex-row sm:items-center">
                    <div className="min-w-0 flex-1">
                      <p className="text-xs text-muted-foreground">{meta.label}</p>
                      <p className={`text-sm ${a.status === "dismissed" ? "text-muted-foreground line-through" : ""}`}>{a.title}</p>
                      <p className="text-xs text-muted-foreground">
                        {[
                          a.quantity ? `${a.quantity}` : null,
                          a.fixtures ? `vs ${a.fixtures.opponent}` : null,
                          a.due_date ? `due ${fmtDay(a.due_date)}` : null,
                          a.detail,
                        ]
                          .filter(Boolean)
                          .join(" · ")}
                      </p>
                    </div>
                    {a.status === "suggested" ? (
                      <div className="flex gap-1">
                        <form action={acceptAction}>
                          <input type="hidden" name="actionId" value={a.id} />
                          <Button type="submit" size="sm">{meta.accept}</Button>
                        </form>
                        <form action={setActionStatus}>
                          <input type="hidden" name="actionId" value={a.id} />
                          <input type="hidden" name="status" value="dismissed" />
                          <Button type="submit" size="icon-sm" variant="ghost" aria-label="Dismiss">
                            <X />
                          </Button>
                        </form>
                      </div>
                    ) : (
                      <Badge variant={a.status === "dismissed" ? "secondary" : "outline"}>
                        {a.status === "accepted" ? "In tasks" : a.status === "done" ? "Done" : "Dismissed"}
                      </Badge>
                    )}
                  </li>
                )
              })}
            </ul>
          </Section>

          <Section title="Original email">
            <pre className="font-sans text-sm leading-relaxed whitespace-pre-wrap">{m.body}</pre>
          </Section>
        </div>

        <Section
          title="Draft reply"
          description="Edit, then copy it or open it in your email app. Starko never sends anything on its own."
          actions={
            draft && (
              <>
                <CopyTextButton text={draft} />
                <a href={mailto} className={buttonVariants({ variant: "outline", size: "sm" })}>
                  <Mail /> Open in email
                </a>
              </>
            )
          }
        >
          {draft ? (
            <form action={saveDraft} className="flex flex-col gap-2">
              <input type="hidden" name="messageId" value={m.id} />
              <textarea name="draft" defaultValue={draft} rows={14} className={`${textareaClass} leading-relaxed`} />
              <Button type="submit" variant="outline" size="sm" className="self-start">
                Save changes
              </Button>
            </form>
          ) : (
            <p className="text-sm text-muted-foreground">Process this email to get a draft.</p>
          )}
        </Section>
      </div>
    </div>
  )
}
