import type { Metadata } from "next"
import Link from "next/link"
import { ChevronRight } from "lucide-react"

import { ActionForm } from "@/components/action-form"
import { ContractFields } from "@/components/contract-fields"
import { Empty, PageHeader, Section, Stat } from "@/components/page-header"
import { Badge } from "@/components/ui/badge"
import { addDays, fmtDate, todayIso } from "@/lib/format"
import { formatMoney } from "@/lib/money"
import { createAdminClient } from "@/lib/supabase/admin"
import { getWorkspace } from "@/lib/workspace"

import { createContract, syncAll } from "./actions"

export const metadata: Metadata = { title: "Contracts" }


const STATUS: Record<string, string> = { active: "Active", draft: "Draft", ended: "Ended" }

export default async function ContractsPage({ searchParams }: PageProps<"/contracts">) {
  const { partner } = await searchParams
  const workspace = await getWorkspace()
  const org = workspace.organisation!.id
  const supabase = createAdminClient()
  const [{ data: contracts }, { data: partners }, { data: obligations }] = await Promise.all([
    supabase
      .from("contracts")
      .select("id, title, starts_on, ends_on, annual_value, status, partner_id, partners(name), contract_rights(id)")
      .eq("organisation_id", org)
      .order("ends_on"),
    supabase.from("partners").select("id, name").eq("organisation_id", org).order("name"),
    supabase.from("obligations").select("status, contract_rights!inner(contract_id)").eq("organisation_id", org),
  ])

  const today = todayIso()
  const currency = workspace.organisation!.currency
  const money = (n: number) => formatMoney(n, currency)
  const progress = new Map<string, { total: number; done: number }>()
  for (const o of obligations ?? []) {
    const id = (o.contract_rights as unknown as { contract_id: string }).contract_id
    const p = progress.get(id) ?? { total: 0, done: 0 }
    p.total++
    if (o.status === "delivered") p.done++
    progress.set(id, p)
  }
  const active = (contracts ?? []).filter((c) => c.status === "active")
  const value = active.reduce((sum, c) => sum + Number(c.annual_value ?? 0), 0)
  const endingSoon = active.filter((c) => c.ends_on >= today && c.ends_on <= addDays(today, 90))
  const withoutContract = (partners ?? []).filter((p) => !(contracts ?? []).some((c) => c.partner_id === p.id))

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Contracts"
        description="Each partner's rights, entered once. Starko creates the deliverables and allocations for every match from them, and keeps them up to date when fixtures change."
        actions={
          active.length ? (
            <ActionForm action={syncAll} submitLabel="Bring all up to date" variant="outline" className="flex items-center gap-2">
              {null}
            </ActionForm>
          ) : undefined
        }
      />

      <div className="grid gap-3 sm:grid-cols-3">
        <Stat label="Active contracts" value={active.length} detail={withoutContract.length ? `${withoutContract.length} partners without one` : "Every partner has one"} />
        <Stat label="Contracted per year" value={value ? money(value) : "–"} detail="Active contracts with a value" />
        <Stat
          label="Ending in 90 days"
          value={endingSoon.length}
          detail={endingSoon[0] ? `${(endingSoon[0].partners as unknown as { name: string }).name}, ${fmtDate(endingSoon[0].ends_on)}` : "No renewals due"}
        />
      </div>

      <Section title="All contracts" flush>
        {contracts?.length ? (
          <ul className="divide-y">
            {contracts.map((c) => {
              const p = progress.get(c.id)
              return (
                <li key={c.id}>
                  <Link href={`/contracts/${c.id}`} className="flex items-center gap-4 px-4 py-3 hover:bg-muted/50">
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium">{(c.partners as unknown as { name: string }).name}</p>
                      <p className="truncate text-xs text-muted-foreground">
                        {c.title} · {fmtDate(c.starts_on)} {c.starts_on.slice(0, 4)} to {fmtDate(c.ends_on)} {c.ends_on.slice(0, 4)} ·{" "}
                        {(c.contract_rights as unknown[]).length} rights
                        {p ? ` · ${p.done}/${p.total} delivered` : ""}
                      </p>
                    </div>
                    {c.annual_value !== null && <span className="hidden text-sm tabular-nums sm:block">{money(Number(c.annual_value))}</span>}
                    <Badge variant={c.status === "active" ? "secondary" : "outline"}>{STATUS[c.status]}</Badge>
                    <ChevronRight className="size-4 text-muted-foreground" />
                  </Link>
                </li>
              )
            })}
          </ul>
        ) : (
          <Empty>No contracts yet. Add one below, then add its rights.</Empty>
        )}
      </Section>

      <Section title="Add a contract" description="Then add the rights it includes: LED, screens, social posts, tickets and so on.">
        {partners?.length ? (
          <ActionForm action={createContract} submitLabel="Add contract">
            <ContractFields partners={partners} today={today} defaultPartner={typeof partner === "string" ? partner : undefined} currency={currency} />
          </ActionForm>
        ) : (
          <p className="text-sm text-muted-foreground">Add a partner first.</p>
        )}
      </Section>
    </div>
  )
}
