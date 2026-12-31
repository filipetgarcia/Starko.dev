import type { Metadata } from "next"
import Link from "next/link"
import { Sparkles } from "lucide-react"

import { Empty, PageHeader, Section, inputClass, textareaClass } from "@/components/page-header"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { cn } from "cn"
import { fmtDateTime, fmtDay } from "@/lib/format"
import { CATEGORY_LABELS } from "@/lib/inbox-labels"
import { clubSwitches } from "@/lib/ai-settings"
import { createAdminClient } from "@/lib/supabase/admin"
import { getWorkspace } from "@/lib/workspace"
import { addMessage, processAll, setActionStatus } from "./actions"

export const metadata: Metadata = { title: "Inbox" }


export default async function InboxPage() {
  const workspace = await getWorkspace()
  const org = workspace.organisation!.id
  const supabase = createAdminClient()

  const [messagesRes, tasksRes] = await Promise.all([
    supabase
      .from("inbox_messages")
      .select("id, from_name, from_email, subject, summary, status, category, received_at, partners(name), inbox_actions(status)")
      .eq("organisation_id", org)
      .order("received_at", { ascending: false })
      .limit(100),
    supabase
      .from("inbox_actions")
      .select("id, title, due_date, kind, message_id, partners(name)")
      .eq("organisation_id", org)
      .eq("status", "accepted")
      .order("due_date", { ascending: true, nullsFirst: false }),
  ])
  if (messagesRes.error) throw new Error(messagesRes.error.message)

  const messages = (messagesRes.data ?? []) as unknown as {
    id: string
    from_name: string | null
    from_email: string
    subject: string
    summary: string | null
    status: "new" | "processed" | "done"
    category: string | null
    received_at: string
    partners: { name: string } | null
    inbox_actions: { status: string }[]
  }[]
  const tasks = (tasksRes.data ?? []) as unknown as {
    id: string
    title: string
    due_date: string | null
    kind: string
    message_id: string
    partners: { name: string } | null
  }[]
  const unprocessed = messages.filter((m) => m.status === "new").length
  const hasKey = Boolean(process.env.ANTHROPIC_API_KEY)
  const aiOn = hasKey && (await clubSwitches(workspace.organisation!.id)).ai

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Inbox"
        description="Emails from partners and the league, read for you: a summary, suggested actions you can accept in one click, and a reply ready to send."
        actions={
          unprocessed > 0 && (
            <form action={processAll}>
              <Button type="submit" size="sm">
                <Sparkles /> Process {unprocessed} new
              </Button>
            </form>
          )
        }
      />
      {!aiOn && (
        <p className="rounded-lg border border-dashed px-3 py-2 text-xs text-muted-foreground">
          {hasKey ? (
            <>Running on built-in rules: AI is switched off in Settings.</>
          ) : (
            <>Running on built-in rules. Add <code>ANTHROPIC_API_KEY</code> to your environment to use Claude for summaries, actions and drafts.</>
          )}
        </p>
      )}

      <div className="grid gap-6 lg:grid-cols-[1fr_340px]">
        <div className="rounded-xl border bg-card">
          {messages.length === 0 && <Empty>No emails yet. Paste one in to try it.</Empty>}
          <ul className="divide-y">
            {messages.map((m) => {
              const open = m.inbox_actions.filter((a) => a.status === "suggested").length
              return (
                <li key={m.id}>
                  <Link href={`/inbox/${m.id}`} className={cn("flex gap-3 px-4 py-3 hover:bg-muted/50", m.status === "done" && "opacity-60")}>
                    <span className={cn("mt-1.5 size-2 shrink-0 rounded-full", m.status === "new" ? "bg-primary" : "bg-transparent")} />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <p className={cn("truncate text-sm", m.status === "new" && "font-semibold")}>{m.from_name ?? m.from_email}</p>
                        {m.category && <Badge variant="outline">{CATEGORY_LABELS[m.category] ?? m.category}</Badge>}
                        {m.partners && <span className="truncate text-xs text-muted-foreground">{m.partners.name}</span>}
                        <span className="ml-auto shrink-0 text-xs text-muted-foreground">{fmtDateTime(m.received_at)}</span>
                      </div>
                      <p className="truncate text-sm">{m.subject}</p>
                      <p className="truncate text-xs text-muted-foreground">
                        {m.summary ?? "Not processed yet"}
                      </p>
                    </div>
                    {open > 0 && (
                      <Badge variant="secondary" className="self-center tabular-nums">
                        {open} to review
                      </Badge>
                    )}
                  </Link>
                </li>
              )
            })}
          </ul>
        </div>

        <div className="flex flex-col gap-6">
          <Section title="Tasks from email" description="Actions you accepted that someone still needs to do." flush>
            {tasks.length === 0 && <Empty>Nothing outstanding.</Empty>}
            <ul className="divide-y">
              {tasks.map((t) => (
                <li key={t.id} className="flex items-start gap-2 px-4 py-2.5">
                  <form action={setActionStatus} className="pt-0.5">
                    <input type="hidden" name="actionId" value={t.id} />
                    <input type="hidden" name="status" value="done" />
                    <button type="submit" aria-label="Mark as done" className="size-4 rounded-full border border-muted-foreground/50 hover:border-foreground" />
                  </form>
                  <Link href={`/inbox/${t.message_id}`} className="min-w-0 flex-1">
                    <p className="text-sm">{t.title}</p>
                    <p className="text-xs text-muted-foreground">
                      {t.partners?.name ?? "General"}
                      {t.due_date ? ` · due ${fmtDay(t.due_date)}` : ""}
                    </p>
                  </Link>
                </li>
              ))}
            </ul>
          </Section>

          <Section title="Add an email" description="Until a mailbox is connected, paste an email in to process it.">
            <form action={addMessage} className="flex flex-col gap-2">
              <div className="flex gap-2">
                <input name="from_name" placeholder="From name" className={inputClass} />
                <input name="from_email" type="email" required placeholder="from@email.com" className={inputClass} />
              </div>
              <input name="subject" required placeholder="Subject" className={inputClass} />
              <textarea name="body" required rows={6} placeholder="Paste the email here" className={textareaClass} />
              <Button type="submit">
                <Sparkles /> Process email
              </Button>
            </form>
          </Section>
        </div>
      </div>
    </div>
  )
}
