import type { Metadata } from "next"
import Link from "next/link"

import { Empty, PageHeader, Section } from "@/components/page-header"
import { ENTITY_LABELS } from "@/lib/activity"
import { fmtDateTime } from "@/lib/format"
import { createAdminClient } from "@/lib/supabase/admin"
import { getWorkspace } from "@/lib/workspace"
import { requestTz } from "@/lib/tz"

export const metadata: Metadata = { title: "Activity log" }

const KIND_LABELS: Record<string, string> = { staff: "Club staff", partner: "Partners and prospects", system: "Starko" }

export default async function ActivityPage({ searchParams }: PageProps<"/activity">) {
  const sp = await searchParams
  const entity = typeof sp.entity === "string" && sp.entity in ENTITY_LABELS ? sp.entity : null
  const kind = typeof sp.who === "string" && sp.who in KIND_LABELS ? sp.who : null
  const partner = typeof sp.partner === "string" && /^[0-9a-f-]{36}$/.test(sp.partner) ? sp.partner : null
  const workspace = await getWorkspace()
  const org = workspace.organisation!.id
  const supabase = createAdminClient()
  let q = supabase
    .from("activity_log")
    .select("id, actor, actor_kind, action, entity, summary, created_at, partner_id, partners(name)")
    .eq("organisation_id", org)
    .order("created_at", { ascending: false })
    .limit(200)
  if (entity) q = q.eq("entity", entity)
  if (kind) q = q.eq("actor_kind", kind)
  if (partner) q = q.eq("partner_id", partner)
  const [{ data }, { data: partners }] = await Promise.all([q, supabase.from("partners").select("id, name").eq("organisation_id", org).order("name")])
  type Row = {
    id: string
    actor: string
    actor_kind: string
    action: string
    entity: string
    summary: string
    created_at: string
    partner_id: string | null
    partners: { name: string } | null
  }
  const rows = (data ?? []) as unknown as Row[]

  const href = (patch: Record<string, string | null>) => {
    const next: Record<string, string | null> = { entity, who: kind, partner, ...patch }
    const params = new URLSearchParams()
    for (const [k, v] of Object.entries(next)) if (v) params.set(k, v)
    const s = params.toString()
    return s ? `/activity?${s}` : "/activity"
  }
  const chip = (on: boolean) => `rounded-full border px-2.5 py-1 text-xs ${on ? "border-foreground bg-foreground text-background" : "bg-card hover:bg-muted"}`

  // Grouped by day, so it reads like a diary.
  const days = new Map<string, Row[]>()
  for (const r of rows) {
    const d = new Date(r.created_at).toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", timeZone: requestTz() })
    days.set(d, [...(days.get(d) ?? []), r])
  }

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Activity log"
        description="Who changed what, and when: your team, partners in their hubs, and Starko itself. Entries can't be edited or deleted."
      />
      <div className="flex flex-col gap-2">
        <div className="flex flex-wrap gap-1.5">
          <Link href={href({ who: null })} scroll={false} className={chip(!kind)}>
            Everyone
          </Link>
          {Object.entries(KIND_LABELS).map(([k, label]) => (
            <Link key={k} href={href({ who: k })} scroll={false} className={chip(kind === k)}>
              {label}
            </Link>
          ))}
        </div>
        <div className="flex flex-wrap gap-1.5">
          <Link href={href({ entity: null })} scroll={false} className={chip(!entity)}>
            Everything
          </Link>
          {Object.entries(ENTITY_LABELS).map(([k, label]) => (
            <Link key={k} href={href({ entity: k })} scroll={false} className={chip(entity === k)}>
              {label}
            </Link>
          ))}
        </div>
        {partner && (
          <p className="text-xs text-muted-foreground">
            Showing {(partners ?? []).find((p) => p.id === partner)?.name ?? "one partner"} only.{" "}
            <Link href={href({ partner: null })} className="underline">
              Show all
            </Link>
          </p>
        )}
      </div>
      {rows.length ? (
        [...days.entries()].map(([day, items]) => (
          <Section key={day} title={day} flush>
            <ul className="divide-y">
              {items.map((r) => (
                <li key={r.id} className="flex items-start gap-3 px-4 py-2.5 text-sm">
                  <span className="w-12 shrink-0 pt-0.5 text-xs tabular-nums text-muted-foreground">{fmtDateTime(r.created_at).split(", ").pop()}</span>
                  <div className="min-w-0 flex-1">
                    <p>
                      <span className="font-medium">{r.actor}</span>
                      {r.actor_kind === "partner" && <span className="text-xs text-muted-foreground"> (outside the club)</span>} {r.summary}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {ENTITY_LABELS[r.entity] ?? r.entity}
                      {r.partners?.name && (
                        <>
                          {" · "}
                          <Link href={href({ partner: r.partner_id })} className="hover:underline">
                            {r.partners.name}
                          </Link>
                        </>
                      )}
                    </p>
                  </div>
                </li>
              ))}
            </ul>
          </Section>
        ))
      ) : (
        <div className="rounded-xl border bg-card">
          <Empty>Nothing recorded yet. Changes appear here as your team and partners use Starko.</Empty>
        </div>
      )}
    </div>
  )
}
