"use client"

import { useState, useTransition } from "react"
import { Loader2 } from "lucide-react"

import { confirmTwoStep, startTwoStep, type EnrolState } from "@/app/(auth)/actions"
import { inputClass } from "@/components/page-header"
import { Button } from "@/components/ui/button"

export function TwoStepSetup() {
  const [enrol, setEnrol] = useState<EnrolState | null>(null)
  const [code, setCode] = useState("")
  const [result, setResult] = useState<{ ok: boolean; message: string } | null>(null)
  const [pending, start] = useTransition()

  if (result?.ok) return <p className="text-sm text-emerald-700">{result.message} You&apos;ll be asked for a code each time you sign in.</p>

  if (!enrol || "error" in enrol) {
    return (
      <div className="flex flex-col items-start gap-2">
        <Button type="button" size="sm" disabled={pending} onClick={() => start(async () => setEnrol(await startTwoStep()))}>
          {pending && <Loader2 className="animate-spin" />}
          Set up two-step verification
        </Button>
        {enrol && "error" in enrol && <p className="text-sm text-destructive">{enrol.error}</p>}
      </div>
    )
  }

  return (
    <div className="flex flex-col gap-3">
      <p className="text-sm">
        1. Scan this with an authenticator app (Microsoft Authenticator, Google Authenticator, 1Password…).
      </p>
      {/* Supabase returns the QR code as an SVG data URL */}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={enrol.qr} alt="QR code for your authenticator app" className="size-44 rounded-md border bg-white p-2" />
      <p className="text-xs text-muted-foreground">
        Can&apos;t scan? Enter this key instead: <code className="break-all">{enrol.secret}</code>
      </p>
      <p className="text-sm">2. Enter the 6-digit code it shows.</p>
      <form
        className="flex flex-wrap items-center gap-2"
        onSubmit={(e) => {
          e.preventDefault()
          start(async () => setResult(await confirmTwoStep(enrol.factorId, code)))
        }}
      >
        <input
          value={code}
          onChange={(e) => setCode(e.target.value)}
          inputMode="numeric"
          autoComplete="one-time-code"
          className={`${inputClass} w-32`}
          aria-label="6-digit code"
        />
        <Button type="submit" size="sm" disabled={pending}>
          {pending && <Loader2 className="animate-spin" />}
          Turn on
        </Button>
      </form>
      {result && !result.ok && <p className="text-sm text-destructive">{result.message}</p>}
    </div>
  )
}
