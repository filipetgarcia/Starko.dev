import type { Metadata } from "next"
import Link from "next/link"
import { connection } from "next/server"

import { requestPasswordReset, signIn, signInWithMicrosoft } from "@/app/(auth)/actions"
import { ActionForm, Field } from "@/components/action-form"
import { inputClass } from "@/components/page-header"
import { Button } from "@/components/ui/button"

export const metadata: Metadata = { title: "Sign in" }

export default async function LoginPage({ searchParams }: PageProps<"/login">) {
  await connection()
  const sp = await searchParams
  const next = typeof sp.next === "string" ? sp.next : "/overview"
  const microsoft = process.env.NEXT_PUBLIC_MICROSOFT_LOGIN === "on"

  if (process.env.AUTH_MODE !== "required") {
    return (
      <div className="flex flex-col gap-3">
        <h1 className="text-lg font-semibold">Demo mode</h1>
        <p className="text-sm text-muted-foreground">
          Login is switched off, so everyone sees the demo club. Set AUTH_MODE=required to turn it on.
        </p>
        <Link className="text-sm font-medium text-primary underline-offset-4 hover:underline" href="/overview">
          Open the demo
        </Link>
      </div>
    )
  }

  return (
    <div className="flex flex-col gap-5">
      <div>
        <h1 className="text-lg font-semibold">Sign in</h1>
        <p className="text-sm text-muted-foreground">Partnerships workspace for your club.</p>
      </div>

      {sp.error === "link" && (
        <p className="text-sm text-destructive">That link has expired or was already used. Sign in, or ask for a new one.</p>
      )}
      {sp.error === "microsoft" && (
        <p className="text-sm text-destructive">Microsoft sign-in didn&apos;t work. Try again or use your email.</p>
      )}

      {microsoft && (
        <form action={signInWithMicrosoft}>
          <input type="hidden" name="next" value={next} />
          <Button type="submit" variant="outline" className="w-full">
            Sign in with Microsoft
          </Button>
        </form>
      )}

      <ActionForm action={signIn} submitLabel="Sign in">
        <input type="hidden" name="next" value={next} />
        <Field label="Email">
          <input name="email" type="email" autoComplete="email" required className={inputClass} />
        </Field>
        <Field label="Password">
          <input name="password" type="password" autoComplete="current-password" required className={inputClass} />
        </Field>
      </ActionForm>

      <details className="text-sm">
        <summary className="cursor-pointer text-muted-foreground">Forgotten your password?</summary>
        <div className="pt-3">
          <ActionForm action={requestPasswordReset} submitLabel="Send reset link" variant="outline">
            <Field label="Email">
              <input name="email" type="email" autoComplete="email" required className={inputClass} />
            </Field>
          </ActionForm>
        </div>
      </details>

      <p className="text-sm text-muted-foreground">
        Been invited?{" "}
        <Link href="/signup" className="font-medium text-primary underline-offset-4 hover:underline">
          Create your account
        </Link>
      </p>
    </div>
  )
}
