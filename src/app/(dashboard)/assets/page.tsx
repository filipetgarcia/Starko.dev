import type { Metadata } from "next"
import Link from "next/link"

import { AssetRow } from "@/components/asset-list"
import { Empty, PageHeader, Stat } from "@/components/page-header"
import { Button } from "@/components/ui/button"
import { cn } from "cn"
import { ASSET_COLUMNS, KIND_LABELS, withUrls, type AssetRecord } from "@/lib/partners"
import { createAdminClient } from "@/lib/supabase/admin"
import { formatBytes } from "@/lib/specs"
import { getWorkspace } from "@/lib/workspace"
import { archiveAsset, restoreAsset } from "../partners/actions"

export const metadata: Metadata = { title: "Asset library" }

const VIEWS = [
  { key: "live", label: "Live & scheduled" },
  { key: "archived", label: "Archive" },
  { key: "issues", label: "Needs fixing" },
] as const

export default async function AssetsPage({ searchParams }: PageProps<"/assets">) {
  const sp = await searchParams
  const view = (VIEWS.find((v) => v.key === sp.view)?.key ?? "live") as (typeof VIEWS)[number]["key"]
  const kind = typeof sp.kind === "string" && KIND_LABELS[sp.kind] ? sp.kind : null

  const workspace = await getWorkspace()
  const supabase = createAdminClient()
  const { data, error } = await supabase
    .from("assets")
    .select(`${ASSET_COLUMNS}, partners(id, name)`)
    .eq("organisation_id", workspace.organisation!.id)
    .order("created_at", { ascending: false })
  if (error) throw new Error(error.message)

  const all = (data ?? []) as unknown as (AssetRecord & { partners: { id: string; name: string } | null })[]
  const counts = {
    live: all.filter((a) => a.lifecycle !== "archived").length,
    archived: all.filter((a) => a.lifecycle === "archived").length,
    issues: all.filter((a) => a.lifecycle !== "archived" && a.spec_status === "failed").length,
    partners: new Set(all.filter((a) => a.lifecycle === "live").map((a) => a.partner_id)).size,
    linked: all.filter((a) => a.source === "link").length,
    storedBytes: all.filter((a) => a.source !== "link").reduce((n, a) => n + (a.size_bytes ?? 0), 0),
  }

  let list = all.filter((a) =>
    view === "archived" ? a.lifecycle === "archived" : view === "issues" ? a.lifecycle !== "archived" && a.spec_status === "failed" : a.lifecycle !== "archived"
  )
  if (kind) list = list.filter((a) => a.kind === kind)
  const assets = await withUrls(list)
  const partnerOf = new Map(list.map((a) => [a.id, a.partners]))

  const href = (next: { view?: string; kind?: string | null }) => {
    const params = new URLSearchParams()
    const v = next.view ?? view
    const k = next.kind === undefined ? kind : next.kind
    if (v !== "live") params.set("view", v)
    if (k) params.set("kind", k)
    const qs = params.toString()
    return qs ? `/assets?${qs}` : "/assets"
  }

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Asset library"
        description="Every partner asset in one place. Live assets are what's in use now; replaced versions are archived, never deleted."
      />

      <div className="grid gap-3 sm:grid-cols-4">
        <Stat label="Live & scheduled" value={counts.live} detail={`across ${counts.partners} partners`} />
        <Stat label="In the archive" value={counts.archived} detail="restorable at any time" />
        <Stat label="Needs fixing" value={counts.issues} detail="failed the artwork spec" />
        <Stat
          label="Stored in Starko"
          value={counts.storedBytes ? formatBytes(counts.storedBytes) : "0 MB"}
          detail={`${counts.linked} linked from SharePoint, OneDrive and others`}
        />
      </div>

      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex gap-1 rounded-lg bg-muted p-1">
          {VIEWS.map((v) => (
            <Link
              key={v.key}
              href={href({ view: v.key })}
              className={cn(
                "rounded-md px-3 py-1 text-sm",
                v.key === view ? "bg-background font-medium shadow-sm" : "text-muted-foreground hover:text-foreground"
              )}
            >
              {v.label} <span className="tabular-nums text-muted-foreground">{counts[v.key]}</span>
            </Link>
          ))}
        </div>
        <div className="flex flex-wrap gap-1">
          <Link href={href({ kind: null })} className={cn("rounded-full border px-2.5 py-0.5 text-xs", !kind && "bg-foreground text-background")}>
            All types
          </Link>
          {Object.entries(KIND_LABELS).map(([k, label]) => (
            <Link
              key={k}
              href={href({ kind: k })}
              className={cn("rounded-full border px-2.5 py-0.5 text-xs", kind === k && "bg-foreground text-background")}
            >
              {label}
            </Link>
          ))}
        </div>
      </div>

      <div className="rounded-xl border bg-card">
        {assets.length === 0 && <Empty>Nothing here.</Empty>}
        <ul className="divide-y">
          {assets.map((a) => {
            const partner = partnerOf.get(a.id)
            return (
              <AssetRow key={a.id} asset={a} partnerName={partner?.name}>
                {partner && (
                  <Link href={`/partners/${partner.id}`} className="text-xs text-muted-foreground hover:underline">
                    Partner →
                  </Link>
                )}
                <form action={a.lifecycle === "archived" ? restoreAsset : archiveAsset}>
                  <input type="hidden" name="assetId" value={a.id} />
                  <Button type="submit" variant={a.lifecycle === "archived" ? "outline" : "ghost"} size="sm">
                    {a.lifecycle === "archived" ? "Make live again" : "Archive"}
                  </Button>
                </form>
              </AssetRow>
            )
          })}
        </ul>
      </div>
    </div>
  )
}
