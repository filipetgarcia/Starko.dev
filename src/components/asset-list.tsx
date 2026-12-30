import { CheckCircle2, CircleAlert, Clock, ExternalLink, FileText, Film, Link2 } from "lucide-react"

import { Badge } from "@/components/ui/badge"
import { fmtDate } from "@/lib/format"
import { PROVIDER_LABELS, type Provider } from "@/lib/links"
import { CHANNEL_LABELS, KIND_LABELS, type AssetRecord } from "@/lib/partners"
import { formatBytes, friendlyType } from "@/lib/specs"

export function SpecBadge({ status }: { status: AssetRecord["spec_status"] }) {
  if (status === "passed")
    return (
      <Badge variant="outline" className="gap-1 border-emerald-200 bg-emerald-50 text-emerald-800">
        <CheckCircle2 /> Meets spec
      </Badge>
    )
  if (status === "failed")
    return (
      <Badge variant="outline" className="gap-1 border-amber-200 bg-amber-50 text-amber-900">
        <CircleAlert /> Needs fixing
      </Badge>
    )
  return (
    <Badge variant="secondary" className="gap-1">
      <Clock /> Not checked
    </Badge>
  )
}

export function LifecycleBadge({ lifecycle }: { lifecycle: AssetRecord["lifecycle"] }) {
  if (lifecycle === "live")
    return <Badge className="border-emerald-200 bg-emerald-600 text-white">Live</Badge>
  if (lifecycle === "scheduled") return <Badge variant="outline">Scheduled</Badge>
  return <Badge variant="secondary">Archived</Badge>
}

export function AssetThumb({ asset }: { asset: AssetRecord }) {
  const isImage = asset.mime_type?.startsWith("image/")
  return (
    <div className="flex size-12 shrink-0 items-center justify-center overflow-hidden rounded-md border bg-muted text-muted-foreground">
      {asset.source === "link" ? (
        <Link2 className="size-5" />
      ) : asset.url && isImage ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={asset.url} alt="" className="size-full object-cover" />
      ) : asset.kind === "video" || asset.mime_type?.startsWith("video/") ? (
        <Film className="size-5" />
      ) : (
        <FileText className="size-5" />
      )}
    </div>
  )
}

export function assetMeta(a: AssetRecord) {
  const parts = [KIND_LABELS[a.kind] ?? a.kind]
  if (a.source === "link") parts.push(`stored in ${PROVIDER_LABELS[(a.external_provider ?? "other") as Provider]}`)
  if (a.channel) parts.push(CHANNEL_LABELS[a.channel] ?? a.channel)
  parts.push(`v${a.version}`)
  if (a.mime_type) parts.push(friendlyType(a.mime_type))
  if (a.size_bytes) parts.push(formatBytes(a.size_bytes))
  if (a.width && a.height) parts.push(`${a.width} × ${a.height}`)
  return parts.join(" · ")
}

export function assetDates(a: AssetRecord) {
  if (a.lifecycle === "archived")
    return `Live ${a.valid_from ? fmtDate(a.valid_from) : "?"} – ${a.archived_at ? fmtDate(a.archived_at) : a.valid_to ? fmtDate(a.valid_to) : "?"}`
  if (a.lifecycle === "scheduled")
    return `Goes live ${a.valid_from ? fmtDate(a.valid_from) : "soon"}${a.valid_to ? ` until ${fmtDate(a.valid_to)}` : ""}`
  return `Live since ${a.valid_from ? fmtDate(a.valid_from) : fmtDate(a.created_at)} · ${a.uploaded_by === "club" ? "added by club" : "from partner"}`
}

export function AssetRow({
  asset,
  partnerName,
  children,
}: {
  asset: AssetRecord
  partnerName?: string
  children?: React.ReactNode
}) {
  return (
    <li className="flex flex-col gap-3 px-4 py-3 sm:flex-row sm:items-center">
      <div className="flex min-w-0 flex-1 gap-3">
        <AssetThumb asset={asset} />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            {asset.url ? (
              <a href={asset.url} target="_blank" rel="noreferrer noopener" className="truncate text-sm font-medium hover:underline">
                {asset.title ?? asset.file_name}
              </a>
            ) : (
              <span className="truncate text-sm font-medium">{asset.title ?? asset.file_name}</span>
            )}
            {partnerName && <span className="text-xs text-muted-foreground">· {partnerName}</span>}
          </div>
          <p className="truncate text-xs text-muted-foreground">
            {asset.source === "link" ? assetMeta(asset) : `${asset.file_name} · ${assetMeta(asset)}`}
          </p>
          <p className="text-xs text-muted-foreground">{assetDates(asset)}</p>
          {asset.partner_note && <p className="mt-1 text-xs">Note: {asset.partner_note}</p>}
          {asset.spec_status === "failed" && asset.spec_notes && (
            <p className="mt-1 text-xs text-amber-900">{asset.spec_notes}</p>
          )}
        </div>
      </div>
      <div className="flex shrink-0 flex-wrap items-center gap-2">
        <LifecycleBadge lifecycle={asset.lifecycle} />
        {asset.source === "link" && asset.url && (
          <a href={asset.url} target="_blank" rel="noreferrer noopener" className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground hover:underline">
            <ExternalLink className="size-3" /> Open in {PROVIDER_LABELS[(asset.external_provider ?? "other") as Provider]}
          </a>
        )}
        {asset.source === "link" && asset.spec_status === "pending" ? (
          <Badge variant="secondary" className="gap-1">
            <Clock /> Check by hand
          </Badge>
        ) : (
          asset.channel && <SpecBadge status={asset.spec_status} />
        )}
        {children}
      </div>
    </li>
  )
}
