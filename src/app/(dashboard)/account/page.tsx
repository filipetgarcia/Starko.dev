import type { Metadata } from "next"

import { changePassword, turnOffTwoStep } from "@/app/(auth)/actions"
import { ActionForm, Field } from "@/components/action-form"
import { inputClass, PageHeader, Section } from "@/components/page-header"
import { TwoStepSetup } from "@/components/two-step-setup"
import { Button } from "@/components/ui/button"
import { createClient } from "@/lib/supabase/server"
import { ROLE_HELP, ROLE_LABELS, getWorkspace } from "@/lib/workspace"

export const metadata: Metadata = { title: "Account" }

export default async function AccountPage({ searchParams }: PageProps<"/account">) {
  const workspace = await getWorkspace()
  const sp = await searchParams

  if (workspace.authMode === "demo") {
    return (
      <div className="flex flex-col gap-6">
        <PageHeader title="Account and security" description="Your sign-in, password and two-step verification." />
        <Section title="Demo mode">
          <p className="text-sm text-muted-foreground">
            Login is switched off, so there&apos;s no account to manage yet. When AUTH_MODE is set to required, everyone signs in
            with their email and password (or Microsoft), and can turn on two-step verification here.
          </p>
        </Section>
      </div>
    )
  }

  const supabase = await createClient()
  const { data: factors } = await supabase.auth.mfa.listFactors()
  const verified = factors?.totp?.find((f) => f.status === "verified")

  return (
    <div className="flex flex-col gap-6">
      <PageHeader title="Account and security" description={`${workspace.displayName} · ${workspace.email}`} />

      <Section title="Your role" description={workspace.organisation?.name}>
        <p className="text-sm">
          <span className="font-medium">{ROLE_LABELS[workspace.role]}.</span>{" "}
          <span className="text-muted-foreground">{ROLE_HELP[workspace.role]}</span>
        </p>
      </Section>

      <Section
        title="Password"
        description={sp.reset ? "You followed a reset link. Choose a new password now." : "At least 12 characters."}
      >
        <div>
          <ActionForm action={changePassword} submitLabel="Change password" resetOnSuccess>
            <div className="flex flex-col gap-2 sm:flex-row">
              <Field label="New password">
                <input name="password" type="password" autoComplete="new-password" minLength={12} required className={inputClass} />
              </Field>
              <Field label="Type it again">
                <input name="confirm" type="password" autoComplete="new-password" minLength={12} required className={inputClass} />
              </Field>
            </div>
          </ActionForm>
        </div>
      </Section>

      <Section title="Two-step verification" description="A code from your phone each time you sign in. Recommended for everyone, and IT will ask for it.">
        <div>
          {verified ? (
            <form action={turnOffTwoStep} className="flex flex-wrap items-center gap-3">
              <p className="text-sm text-emerald-700">On, using your authenticator app.</p>
              <input type="hidden" name="factorId" value={verified.id} />
              <Button type="submit" size="sm" variant="outline">
                Turn off
              </Button>
            </form>
          ) : (
            <TwoStepSetup />
          )}
        </div>
      </Section>
    </div>
  )
}
