import type { Metadata } from "next"
import { FileCheck2, ImageOff, Link2, ListChecks, type LucideIcon } from "lucide-react"

import { Badge } from "@/components/ui/badge"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import Link from "next/link"
import { ArrowRight } from "lucide-react"

import { HealthBadge } from "@/components/health-card"
import { getPartnerHealth } from "@/lib/health"
import { getOverview } from "@/lib/overview"
import { createAdminClient } from "@/lib/supabase/admin"
import { fmtDateTime, hoursAgoIso, todayIso } from "@/lib/format"
import { getWorkspace } from "@/lib/workspace"

export const metadata: Metadata = { title: "Overview" }

export default async function OverviewPage() {
  const workspace = await getWorkspace()
  const orgId = workspace.organisation!.id
  const supabase = createAdminClient()
  const [{ stats: s, partners }, inboxRes, requestsRes, stepsRes, queriedRes, health] = await Promise.all([
    getOverview(orgId),
    supabase.from("inbox_messages").select("id", { count: "exact", head: true }).eq("organisation_id", orgId).neq("status", "done"),
    supabase.from("allocation_requests").select("id", { count: "exact", head: true }).eq("organisation_id", orgId).eq("status", "requested"),
    supabase
      .from("activation_steps")
      .select("id, activations!inner(status)", { count: "exact", head: true })
      .eq("organisation_id", orgId)
      .is("done_at", null)
      .lt("due_date", todayIso())
      .in("activations.status", ["planned", "in_progress"]),
    supabase.from("proof").select("id", { count: "exact", head: true }).eq("organisation_id", orgId).eq("partner_status", "queried"),
    getPartnerHealth(orgId),
  ])
  const { data: recentMoves } = await supabase
    .from("fixture_changes")
    .select("id, old_kickoff, new_kickoff, created_at, fixture_id, fixtures(opponent, is_home)")
    .eq("organisation_id", orgId)
    .gte("created_at", hoursAgoIso(7 * 24))
    .order("created_at", { ascending: false })
    .limit(5)
  const needsAttention = partners
    .map((p) => ({ ...p, h: health.get(p.id) }))
    .filter((p) => p.h && (p.h.band === "at_risk" || p.h.band === "watch"))
    .sort((a, b) => a.h!.score - b.h!.score)
  const today = [
    { label: "Emails to deal with", value: inboxRes.count ?? 0, href: "/inbox" },
    { label: "Ticket requests to confirm", value: requestsRes.count ?? 0, href: "/partners" },
    { label: "Overdue activation steps", value: stepsRes.count ?? 0, href: "/activations" },
    { label: "Proof queried by partners", value: queriedRes.count ?? 0, href: "/proof" },
  ]
  const firstName = workspace.displayName.split(" ")[0]

  const stats: { label: string; icon: LucideIcon; value: number; detail: string }[] = [
    { label: "Obligations due this week", icon: ListChecks, ...s.obligationsDueThisWeek },
    { label: "Assets missing", icon: ImageOff, ...s.assetsMissing },
    { label: "Partner hubs awaiting artwork", icon: Link2, ...s.uploadLinksAwaiting },
    { label: "Proof collected", icon: FileCheck2, ...s.proofCollected },
  ]

  return (
    <div className="flex flex-col gap-8">
      <div>
        <p className="text-sm text-muted-foreground">{workspace.organisation!.name}</p>
        <h1 className="mt-1 text-2xl font-semibold tracking-tight">Welcome back, {firstName}</h1>
      </div>

      <div className="grid gap-px overflow-hidden rounded-xl border bg-border sm:grid-cols-2 xl:grid-cols-4">
        {today.map((t) => (
          <Link key={t.label} href={t.href} className="group flex items-center justify-between gap-3 bg-card px-4 py-3 hover:bg-muted/50">
            <div>
              <p className="text-xs text-muted-foreground">{t.label}</p>
              <p className={`text-xl font-semibold tabular-nums ${t.value ? "" : "text-muted-foreground"}`}>{t.value}</p>
            </div>
            <ArrowRight className="size-4 text-muted-foreground transition-transform group-hover:translate-x-0.5" />
          </Link>
        ))}
      </div>

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {stats.map((stat) => (
          <Card key={stat.label} className="border shadow-none ring-0">
            <CardHeader>
              <CardDescription className="flex items-center justify-between gap-2">
                <span>{stat.label}</span>
                <stat.icon className="size-4 shrink-0 text-primary" />
              </CardDescription>
              <CardTitle className="text-3xl font-semibold tabular-nums tracking-tight">
                {stat.value}
              </CardTitle>
            </CardHeader>
            <CardContent>
              <p className="text-xs text-muted-foreground">{stat.detail}</p>
            </CardContent>
          </Card>
        ))}
      </div>

      {(recentMoves ?? []).length > 0 && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          <p className="font-medium">Moved this week</p>
          <ul className="mt-1 flex flex-col gap-0.5">
            {(recentMoves ?? []).map((m) => {
              const fx = m.fixtures as unknown as { opponent: string; is_home: boolean } | null
              return (
                <li key={m.id}>
                  <Link href={`/fixtures/${m.fixture_id}`} className="hover:underline">
                    {fx?.is_home === false ? "at" : "vs"} {fx?.opponent}: {fmtDateTime(m.old_kickoff)} → {fmtDateTime(m.new_kickoff)}
                  </Link>
                </li>
              )
            })}
          </ul>
        </div>
      )}

      {needsAttention.length > 0 && (
        <Card className="border shadow-none ring-0">
          <CardHeader>
            <CardTitle>Partners to look after</CardTitle>
            <CardDescription>Early warnings, worst first. Fix these before renewal talks start.</CardDescription>
          </CardHeader>
          <CardContent className="px-0">
            <ul className="divide-y border-t">
              {needsAttention.map((p) => (
                <li key={p.id}>
                  <Link href={`/partners/${p.id}`} className="flex items-center gap-3 px-4 py-3 hover:bg-muted/50">
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium">{p.name}</p>
                      <p className="truncate text-xs text-muted-foreground">
                        {p.h!.reasons.filter((r) => r.tone === "bad").slice(0, 2).map((r) => r.text).join(" · ")}
                      </p>
                    </div>
                    <HealthBadge h={p.h!} />
                  </Link>
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
      )}

      <Card className="border shadow-none ring-0">
        <CardHeader>
          <CardTitle>Partners</CardTitle>
          <CardDescription>Open obligations by partner this season</CardDescription>
        </CardHeader>
        <CardContent className="px-0">
          <ul className="divide-y border-t">
            {partners.map((sponsor) => (
              <li key={sponsor.id}>
                <Link href={`/partners/${sponsor.id}`} className="flex items-center gap-4 px-4 py-3 hover:bg-muted/50">
                <div className="flex size-8 shrink-0 items-center justify-center rounded-md bg-muted text-xs font-medium text-muted-foreground">
                  {sponsor.name.split(" ").map((word) => word[0]).slice(0, 2).join("")}
                </div>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium">{sponsor.name}</p>
                  <p className="truncate text-xs text-muted-foreground">{sponsor.tier}</p>
                </div>
                <div className="hidden text-right text-xs text-muted-foreground sm:block">
                  {sponsor.delivered} delivered
                </div>
                {health.get(sponsor.id) && <HealthBadge h={health.get(sponsor.id)!} showScore={false} />}
                {sponsor.open > 0 ? (
                  <Badge variant="secondary" className="tabular-nums">
                    {sponsor.open} open
                  </Badge>
                ) : (
                  <Badge variant="outline">Up to date</Badge>
                )}
                </Link>
              </li>
            ))}
          </ul>
        </CardContent>
      </Card>
    </div>
  )
}
