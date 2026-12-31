import type { Metadata } from "next"

import { ImportWizard } from "@/components/import-wizard"
import { Empty, PageHeader, Section } from "@/components/page-header"
import { fmtDateTime } from "@/lib/format"
import { IMPORT_SPECS, type ImportKind } from "@/lib/import-spec"
import { createAdminClient } from "@/lib/supabase/admin"
import { getWorkspace } from "@/lib/workspace"

export const metadata: Metadata = { title: "Import" }

export default async function ImportPage({ searchParams }: PageProps<"/import">) {
  const workspace = await getWorkspace()
  const sp = await searchParams
  const kind = typeof sp.kind === "string" && sp.kind in IMPORT_SPECS ? (sp.kind as ImportKind) : "partners"
  const { data: runs } = await createAdminClient()
    .from("import_runs")
    .select("id, kind, file_name, rows_total, rows_imported, rows_skipped, created_by, created_at")
    .eq("organisation_id", workspace.organisation!.id)
    .order("created_at", { ascending: false })
    .limit(10)

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Import from a spreadsheet"
        description="Bring in partners, contracts, fixtures, deliverables, allocations and inventory from the Excel files you already keep. Import partners and fixtures first, then the rest."
      />
      <ImportWizard initialKind={kind} />
      <Section title="Recent imports" flush>
        {runs?.length ? (
          <ul className="divide-y">
            {runs.map((r) => (
              <li key={r.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-sm">
                <span>
                  <span className="font-medium">{IMPORT_SPECS[r.kind as ImportKind].title}</span>
                  {r.file_name && <span className="text-muted-foreground"> · {r.file_name}</span>}
                </span>
                <span className="text-muted-foreground">
                  {r.rows_imported} imported{r.rows_skipped ? `, ${r.rows_skipped} skipped` : ""} · {r.created_by} ·{" "}
                  {fmtDateTime(r.created_at)}
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <Empty>Nothing imported yet.</Empty>
        )}
      </Section>
    </div>
  )
}
