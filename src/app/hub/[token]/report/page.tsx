import type { Metadata } from "next"
import { Suspense } from "react"
import Link from "next/link"
import { connection } from "next/server"
import { notFound } from "next/navigation"
import { ArrowLeft } from "lucide-react"

import { PartnerReportView } from "@/components/partner-report"
import { getPartnerReport, readPeriod } from "@/lib/reports"
import { getLinkContext } from "@/lib/upload-links"

export const metadata: Metadata = { title: "Your partnership report", robots: { index: false, follow: false } }

export default function HubReportPage(props: PageProps<"/hub/[token]/report">) {
  return (
    <Suspense fallback={<div className="mx-auto mt-10 h-60 max-w-4xl animate-pulse rounded-xl bg-muted" />}>
      <Content {...props} />
    </Suspense>
  )
}

async function Content({ params, searchParams }: PageProps<"/hub/[token]/report">) {
  await connection()
  const { token } = await params
  const result = await getLinkContext(token)
  if (!result.ok) notFound()
  const { ctx } = result
  const report = await getPartnerReport(ctx.organisation.id, ctx.partner.id, readPeriod(await searchParams), "partner")
  if (!report) notFound()

  return (
    <div className="min-h-svh bg-muted/30 print:bg-white">
      <div className="mx-auto max-w-4xl px-6 pt-6 print:hidden">
        <Link href={`/hub/${token}`} className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
          <ArrowLeft className="size-4" /> Back to your hub
        </Link>
      </div>
      <PartnerReportView report={report} basePath={`/hub/${token}/report`} />
    </div>
  )
}
