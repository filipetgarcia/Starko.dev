import type { Metadata } from "next"
import Link from "next/link"
import { ChevronRight } from "lucide-react"

import { ActionForm } from "@/components/action-form"
import { Empty, PageHeader } from "@/components/page-header"
import { PartnerFields } from "@/components/partner-fields"
import { Badge } from "@/components/ui/badge"
import { fmtDate, initials, plural, relativeDue } from "@/lib/format"
import { HealthBadge } from "@/components/health-card"
import { getPartnerHealth } from "@/lib/health"
import { getPartnerList } from "@/lib/partners"
import { getWorkspace } from "@/lib/workspace"
import { createPartner } from "./actions"

export const metadata: Metadata = { title: "Partners" }

export default async function PartnersPage() {
  const workspace = await getWorkspace()
  const [partners, health] = await Promise.all([getPartnerList(workspace.organisation!.id), getPartnerHealth(workspace.organisation!.id)])
  const atRisk = partners.filter((p) => health.get(p.id)?.band === "at_risk").length
  const watch = partners.filter((p) => health.get(p.id)?.band === "watch").length

  return (
    <div className="flex flex-col gap-8">
      <PageHeader
        title="Partners"
        description={`Every partner, what's live for them, what they're owed and what's coming up.${atRisk || watch ? ` ${atRisk} at risk, ${watch} to watch.` : ""}`}
      />

      <details className="rounded-xl border bg-card" open={partners.length === 0}>
        <summary className="cursor-pointer px-4 py-3 text-sm font-semibold">Add a partner</summary>
        <div className="border-t px-4 py-4">
          <ActionForm action={createPartner} submitLabel="Add partner">
            <PartnerFields />
          </ActionForm>
        </div>
      </details>

      <div className="rounded-xl border bg-card">
        {partners.length === 0 && <Empty>No partners yet.</Empty>}
        <ul className="divide-y">
          {partners.map((p) => (
            <li key={p.id}>
              <Link href={`/partners/${p.id}`} className="flex items-center gap-4 px-4 py-3 hover:bg-muted/50">
                <div className="flex size-9 shrink-0 items-center justify-center rounded-md bg-muted text-xs font-medium text-muted-foreground">
                  {initials(p.name)}
                </div>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium">{p.name}</p>
                  <p className="truncate text-xs text-muted-foreground">
                    {p.tier}
                    {p.contact_name ? ` · ${p.contact_name}` : ""}
                    {p.contract_end ? ` · contract ends ${fmtDate(p.contract_end)}` : ""}
                  </p>
                </div>
                <div className="hidden w-32 text-xs text-muted-foreground md:block">
                  {plural(p.liveAssets, "live asset")}
                  <br />
                  {p.archivedAssets} archived
                </div>
                <div className="hidden w-32 text-xs text-muted-foreground md:block">
                  {p.tickets ? `${p.tickets.remaining} of ${p.tickets.total} tickets left` : "No ticket allocation"}
                </div>
                <div className="hidden w-48 truncate text-xs text-muted-foreground lg:block">
                  {p.nextActivation
                    ? `${p.nextActivation.title} · ${relativeDue(p.nextActivation.activation_date)}`
                    : "No activation planned"}
                </div>
                {health.get(p.id) && <HealthBadge h={health.get(p.id)!} />}
                {p.openObligations > 0 ? (
                  <Badge variant="secondary" className="tabular-nums">
                    {p.openObligations} open
                  </Badge>
                ) : (
                  <Badge variant="outline">Up to date</Badge>
                )}
                <ChevronRight className="size-4 text-muted-foreground" />
              </Link>
            </li>
          ))}
        </ul>
      </div>
    </div>
  )
}

