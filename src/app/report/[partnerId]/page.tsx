import type { Metadata } from "next"
import { Suspense } from "react"
import Link from "next/link"
import { notFound, redirect } from "next/navigation"
import { ArrowLeft } from "lucide-react"

import { PartnerReportView } from "@/components/partner-report"
import { getPartnerReport, readPeriod } from "@/lib/reports"
import { getWorkspace } from "@/lib/workspace"

export const metadata: Metadata = { title: "Partner report", robots: { index: false, follow: false } }

// Full-page and print-friendly, so it sits outside the app's sidebar layout.
export default function ReportPage(props: PageProps<"/report/[partnerId]">) {
  return (
    <Suspense fallback={<div className="mx-auto mt-10 h-60 max-w-4xl animate-pulse rounded-xl bg-muted" />}>
      <Content {...props} />
    </Suspense>
  )
}

async function Content({ params, searchParams }: PageProps<"/report/[partnerId]">) {
  const workspace = await getWorkspace()
  if (!workspace.signedIn) redirect("/login")
  if (!workspace.organisation) notFound()
  const { partnerId } = await params
  if (!/^[0-9a-f-]{36}$/.test(partnerId)) notFound()
  const report = await getPartnerReport(workspace.organisation.id, partnerId, readPeriod(await searchParams), "club")
  if (!report) notFound()

  return (
    <div className="min-h-svh bg-muted/30 print:bg-white">
      <div className="mx-auto max-w-4xl px-6 pt-6 print:hidden">
        <Link href={`/partners/${partnerId}`} className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
          <ArrowLeft className="size-4" /> {report.partner.name}
        </Link>
      </div>
      <PartnerReportView report={report} basePath={`/report/${partnerId}`} />
    </div>
  )
}
