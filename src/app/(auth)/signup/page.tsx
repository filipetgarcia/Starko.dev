import type { Metadata } from "next"
import Link from "next/link"

import { signUp } from "@/app/(auth)/actions"
import { ActionForm, Field } from "@/components/action-form"
import { inputClass } from "@/components/page-header"

export const metadata: Metadata = { title: "Create your account" }

export default function SignupPage() {
  return (
    <div className="flex flex-col gap-5">
      <div>
        <h1 className="text-lg font-semibold">Create your account</h1>
        <p className="text-sm text-muted-foreground">Use the email your club invited. Only invited emails can join.</p>
      </div>
      <ActionForm action={signUp} submitLabel="Create account">
        <Field label="Your name">
          <input name="name" autoComplete="name" required className={inputClass} />
        </Field>
        <Field label="Email">
          <input name="email" type="email" autoComplete="email" required className={inputClass} />
        </Field>
        <Field label="Password" hint="At least 12 characters. A short sentence works well.">
          <input name="password" type="password" autoComplete="new-password" minLength={12} required className={inputClass} />
        </Field>
      </ActionForm>
      <p className="text-sm text-muted-foreground">
        Already have an account?{" "}
        <Link href="/login" className="font-medium text-primary underline-offset-4 hover:underline">
          Sign in
        </Link>
      </p>
    </div>
  )
}
