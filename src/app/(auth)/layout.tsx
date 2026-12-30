import { Suspense } from "react"

export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex min-h-svh items-center justify-center bg-muted/40 p-4">
      <div className="w-full max-w-sm">
        <div className="mb-6 flex items-center gap-2">
          <div className="flex size-7 items-center justify-center rounded-md bg-primary text-sm font-semibold text-primary-foreground">
            S
          </div>
          <span className="text-[15px] font-semibold tracking-tight">Starko</span>
        </div>
        <div className="rounded-xl border bg-background p-6">
          <Suspense>{children}</Suspense>
        </div>
      </div>
    </div>
  )
}
