"use server"

import { headers } from "next/headers"
import { redirect } from "next/navigation"

import type { FormState } from "@/components/action-form"
import { email as readEmail, str } from "@/lib/form-values"
import { createAdminClient } from "@/lib/supabase/admin"
import { createClient } from "@/lib/supabase/server"

const MIN_PASSWORD = 12

// Only send people back to a page on this site.
function safeNext(value: FormDataEntryValue | null) {
  const v = String(value ?? "")
  return v.startsWith("/") && !v.startsWith("//") && !v.startsWith("/\\") ? v : "/overview"
}

async function siteOrigin() {
  if (process.env.NEXT_PUBLIC_SITE_URL) return process.env.NEXT_PUBLIC_SITE_URL.replace(/\/$/, "")
  const h = await headers()
  const host = h.get("x-forwarded-host") ?? h.get("host")
  const proto = h.get("x-forwarded-proto") ?? "https"
  return `${proto}://${host}`
}

function checkPassword(password: string) {
  if (password.length < MIN_PASSWORD) return `Use at least ${MIN_PASSWORD} characters.`
  if (password.length > 128) return "That's too long."
  return null
}

export async function signIn(_prev: FormState, formData: FormData): Promise<FormState> {
  const em = readEmail(formData, "email")
  const password = String(formData.get("password") ?? "")
  if (!em.ok || !em.value || !password) return { ok: false, message: "Enter your email and password." }

  const supabase = await createClient()
  const { error } = await supabase.auth.signInWithPassword({ email: em.value, password })
  if (error) return { ok: false, message: "That email and password don't match." }

  const { data: aal } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel()
  if (aal?.nextLevel === "aal2" && aal.currentLevel !== "aal2") {
    redirect(`/login/verify?next=${encodeURIComponent(safeNext(formData.get("next")))}`)
  }
  redirect(safeNext(formData.get("next")))
}

export async function verifyCode(_prev: FormState, formData: FormData): Promise<FormState> {
  const code = str(formData, "code", 10).replace(/\s/g, "")
  if (!/^\d{6}$/.test(code)) return { ok: false, message: "Enter the 6-digit code from your authenticator app." }
  const supabase = await createClient()
  const { data } = await supabase.auth.mfa.listFactors()
  const factor = data?.totp?.find((f) => f.status === "verified")
  if (!factor) redirect(safeNext(formData.get("next")))
  const { error } = await supabase.auth.mfa.challengeAndVerify({ factorId: factor.id, code })
  if (error) return { ok: false, message: "That code didn't work. Codes change every 30 seconds, so try the newest one." }
  redirect(safeNext(formData.get("next")))
}

export async function signInWithMicrosoft(formData: FormData) {
  const supabase = await createClient()
  const next = safeNext(formData.get("next"))
  const { data, error } = await supabase.auth.signInWithOAuth({
    provider: "azure",
    options: { redirectTo: `${await siteOrigin()}/auth/callback?next=${encodeURIComponent(next)}`, scopes: "email" },
  })
  if (error || !data.url) redirect("/login?error=microsoft")
  redirect(data.url)
}

// Only invited emails can create an account.
export async function signUp(_prev: FormState, formData: FormData): Promise<FormState> {
  const em = readEmail(formData, "email")
  const password = String(formData.get("password") ?? "")
  const name = str(formData, "name", 80)
  if (!em.ok || !em.value) return { ok: false, message: "Enter the email you were invited with." }
  if (!name) return { ok: false, message: "Enter your name." }
  const weak = checkPassword(password)
  if (weak) return { ok: false, message: weak }

  const { data: invite } = await createAdminClient()
    .from("invites")
    .select("email")
    .ilike("email", em.value)
    .limit(1)
    .maybeSingle()
  if (!invite) {
    return { ok: false, message: "There's no invite for that email. Ask an admin at your club to invite you first." }
  }

  const supabase = await createClient()
  const { data, error } = await supabase.auth.signUp({
    email: em.value,
    password,
    options: { data: { full_name: name }, emailRedirectTo: `${await siteOrigin()}/auth/callback?next=/overview` },
  })
  if (error) {
    return {
      ok: false,
      message: /pwned|leaked|weak/i.test(error.message)
        ? "That password has appeared in a data breach. Please choose another."
        : "Couldn't create the account. If you already have one, sign in instead.",
    }
  }
  if (data.session) redirect("/overview")
  return { ok: true, message: "Check your inbox: we've sent a link to confirm your email." }
}

export async function requestPasswordReset(_prev: FormState, formData: FormData): Promise<FormState> {
  const em = readEmail(formData, "email")
  if (!em.ok || !em.value) return { ok: false, message: "Enter your email." }
  const supabase = await createClient()
  await supabase.auth.resetPasswordForEmail(em.value, {
    redirectTo: `${await siteOrigin()}/auth/callback?next=/account?reset=1`,
  })
  // Same answer either way, so nobody can find out which emails have accounts.
  return { ok: true, message: "If there's an account for that email, a reset link is on its way." }
}

export async function signOut() {
  const supabase = await createClient()
  await supabase.auth.signOut()
  redirect("/login")
}

// ── Account page ──────────────────────────────────────────────

export async function changePassword(_prev: FormState, formData: FormData): Promise<FormState> {
  const password = String(formData.get("password") ?? "")
  if (password !== String(formData.get("confirm") ?? "")) return { ok: false, message: "The two passwords don't match." }
  const weak = checkPassword(password)
  if (weak) return { ok: false, message: weak }
  const supabase = await createClient()
  const { data } = await supabase.auth.getUser()
  if (!data.user) return { ok: false, message: "Please sign in again." }
  const { error } = await supabase.auth.updateUser({ password })
  if (error) {
    return {
      ok: false,
      message: /pwned|leaked|weak/i.test(error.message)
        ? "That password has appeared in a data breach. Please choose another."
        : "Couldn't change it. Sign out, sign in again and retry.",
    }
  }
  return { ok: true, message: "Password changed." }
}

export type EnrolState = { factorId: string; qr: string; secret: string } | { error: string }

export async function startTwoStep(): Promise<EnrolState> {
  const supabase = await createClient()
  const { data: user } = await supabase.auth.getUser()
  if (!user.user) return { error: "Please sign in again." }
  // Clear any half-finished setup first.
  const { data: factors } = await supabase.auth.mfa.listFactors()
  for (const f of factors?.all ?? []) {
    if (f.status === "unverified") await supabase.auth.mfa.unenroll({ factorId: f.id })
  }
  const { data, error } = await supabase.auth.mfa.enroll({ factorType: "totp", friendlyName: "Authenticator app" })
  if (error || !data) return { error: "Couldn't start set-up. Try again." }
  return { factorId: data.id, qr: data.totp.qr_code, secret: data.totp.secret }
}

export async function confirmTwoStep(factorId: string, code: string): Promise<{ ok: boolean; message: string }> {
  const clean = code.replace(/\s/g, "")
  if (!/^\d{6}$/.test(clean)) return { ok: false, message: "Enter the 6-digit code." }
  const supabase = await createClient()
  const { error } = await supabase.auth.mfa.challengeAndVerify({ factorId, code: clean })
  if (error) return { ok: false, message: "That code didn't work. Try the newest one." }
  return { ok: true, message: "Two-step verification is on." }
}

export async function turnOffTwoStep(formData: FormData) {
  const supabase = await createClient()
  const factorId = String(formData.get("factorId") ?? "")
  await supabase.auth.mfa.unenroll({ factorId })
  redirect("/account")
}
