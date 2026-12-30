import type { Metadata } from "next"
import { connection } from "next/server"

import { signOut, verifyCode } from "@/app/(auth)/actions"
import { ActionForm, Field } from "@/components/action-form"
import { inputClass } from "@/components/page-header"
import { Button } from "@/components/ui/button"

export const metadata: Metadata = { title: "Two-step verification" }

export default async function VerifyPage({ searchParams }: PageProps<"/login/verify">) {
  await connection()
  const sp = await searchParams
  const next = typeof sp.next === "string" ? sp.next : "/overview"
  return (
    <div className="flex flex-col gap-5">
      <div>
        <h1 className="text-lg font-semibold">Enter your code</h1>
        <p className="text-sm text-muted-foreground">Open your authenticator app and enter the 6-digit code for Starko.</p>
      </div>
      <ActionForm action={verifyCode} submitLabel="Continue">
        <input type="hidden" name="next" value={next} />
        <Field label="Code">
          <input
            name="code"
            inputMode="numeric"
            autoComplete="one-time-code"
            pattern="[0-9 ]{6,7}"
            required
            className={inputClass}
          />
        </Field>
      </ActionForm>
      <form action={signOut}>
        <Button type="submit" variant="ghost" size="sm">
          Use a different account
        </Button>
      </form>
    </div>
  )
}
