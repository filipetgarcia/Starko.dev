import type { Metadata } from "next"
import { Suspense } from "react"
import { redirect } from "next/navigation"

export const metadata: Metadata = { title: "Partner hub", robots: { index: false, follow: false } }

// Old upload links now open the partner hub, which includes the artwork uploads.
export default function UploadPage({ params }: PageProps<"/u/[token]">) {
  return (
    <Suspense fallback={null}>
      <RedirectToHub params={params} />
    </Suspense>
  )
}

async function RedirectToHub({ params }: { params: PageProps<"/u/[token]">["params"] }) {
  const { token } = await params
  redirect(`/hub/${token}#artwork`)
  return null
}
