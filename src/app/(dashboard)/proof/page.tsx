import type { Metadata } from "next"
import Link from "next/link"

import { Empty, PageHeader, Stat } from "@/components/page-header"
import { Badge } from "@/components/ui/badge"
import { fmtDate } from "@/lib/format"
import { createAdminClient } from "@/lib/supabase/admin"
import { withProofUrls } from "@/lib/storage"
import { getWorkspace } from "@/lib/workspace"

export const metadata: Metadata = { title: "Proof" }

type ProofRow = {
  id: string
  file_path: string | null
  file_name: string | null
  external_url: string | null
  title: string | null
  note: string | null
  partner_status: "pending" | "approved" | "queried"
  partner_comment: string | null
  created_at: string
  reviewed_at: string | null
  obligations: { partner_id: string | null; partners: { id: string; name: string } | null; fixtures: { opponent: string } | null } | null
}

const ORDER = { queried: 0, pending: 1, approved: 2 }

export default async function ProofPage() {
  const workspace = await getWorkspace()
  const { data, error } = await createAdminClient()
    .from("proof")
    .select("id, title, note, file_path, file_name, external_url, partner_status, partner_comment, created_at, reviewed_at, obligations(partner_id, partners(id, name), fixtures(opponent))")
    .eq("organisation_id", workspace.organisation!.id)
    .order("created_at", { ascending: false })
  if (error) throw new Error(error.message)

  const rows = (await withProofUrls((data ?? []) as unknown as ProofRow[])).sort((a, b) => ORDER[a.partner_status] - ORDER[b.partner_status])
  const count = (s: ProofRow["partner_status"]) => rows.filter((r) => r.partner_status === s).length

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Proof"
        description="Photos, playout logs and reports for every delivered item. Add proof from Obligations; partners sign off or query it from their hub."
      />
      <div className="grid gap-3 sm:grid-cols-3">
        <Stat label="Queried by partners" value={count("queried")} detail="Need a response" />
        <Stat label="Awaiting sign-off" value={count("pending")} />
        <Stat label="Signed off" value={count("approved")} detail={rows.length ? `${Math.round((count("approved") / rows.length) * 100)}% of all proof` : undefined} />
      </div>
      <div className="rounded-xl border bg-card">
        {rows.length === 0 && <Empty>No proof yet.</Empty>}
        <ul className="divide-y">
          {rows.map((p) => (
            <li key={p.id} className="flex items-start gap-3 px-4 py-3">
              <div className="min-w-0 flex-1">
                <p className="text-sm">
                  {p.title ?? "Proof"}
                  {p.url ? (
                    <a href={p.url} target="_blank" rel="noreferrer noopener" className="ml-2 text-xs text-muted-foreground hover:underline">
                      View
                    </a>
                  ) : (
                    <span className="ml-2 text-xs text-amber-800">no file</span>
                  )}
                </p>
                <p className="text-xs text-muted-foreground">
                  {p.obligations?.partners ? (
                    <Link href={`/partners/${p.obligations.partners.id}`} className="hover:underline">
                      {p.obligations.partners.name}
                    </Link>
                  ) : (
                    "League"
                  )}
                  {p.obligations?.fixtures ? ` · vs ${p.obligations.fixtures.opponent}` : ""} · {fmtDate(p.created_at)}
                  {p.note ? ` · ${p.note}` : ""}
                </p>
                {p.partner_comment && <p className="mt-1 text-xs text-amber-900">“{p.partner_comment}”</p>}
              </div>
              {p.partner_status === "approved" ? (
                <Badge variant="outline" className="border-emerald-200 bg-emerald-50 text-emerald-800">
                  Signed off
                </Badge>
              ) : p.partner_status === "queried" ? (
                <Badge variant="outline" className="border-amber-200 bg-amber-50 text-amber-900">
                  Queried
                </Badge>
              ) : (
                <Badge variant="secondary">Awaiting partner</Badge>
              )}
            </li>
          ))}
        </ul>
      </div>
    </div>
  )
}
