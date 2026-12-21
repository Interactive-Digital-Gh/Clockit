"use client"

import { useState, type FormEvent } from "react"
import Link from "next/link"
import { ArrowLeft, CheckCircle2, Loader2 } from "lucide-react"

import { ClockitLogo } from "@/components/clockit-logo"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { ApiError, setupTemporaryStaff } from "@/lib/browser-session"

export default function TemporaryStaffSetupPage() {
  const [error, setError] = useState("")
  const [saving, setSaving] = useState(false)
  const [done, setDone] = useState(false)

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const fields = new FormData(event.currentTarget)
    const password = String(fields.get("new_password"))
    if (password !== fields.get("confirm_password")) {
      setError("The new passwords don’t match.")
      return
    }
    setError("")
    setSaving(true)
    try {
      await setupTemporaryStaff(String(fields.get("email")).trim(), String(fields.get("temporary_password")).trim(), password)
      setDone(true)
    } catch (cause) {
      setError(cause instanceof ApiError ? cause.message : "Could not set up your account. Try again.")
    } finally {
      setSaving(false)
    }
  }

  return (
    <main className="bg-phone-wash flex min-h-dvh flex-col items-center justify-center px-5 py-8">
      <div className="w-full max-w-[460px]">
        <ClockitLogo className="mb-8" />
        <section className="rounded-3xl border border-line bg-card p-6 shadow-control sm:p-8" aria-labelledby="setup-heading">
          {done ? (
            <div className="space-y-4" role="status">
              <CheckCircle2 aria-hidden="true" className="size-8 text-brand" />
              <h1 id="setup-heading" className="text-[28px] leading-tight font-semibold text-ink">Your account is ready</h1>
              <p className="text-sm text-ink-secondary">Sign in using your email and the password you just chose.</p>
              <Link href="/login?method=password" className="btn-action inline-flex min-h-11 items-center rounded-full px-5 text-sm font-semibold">Go to sign in</Link>
            </div>
          ) : (
            <>
              <Link href="/login" className="mb-5 inline-flex items-center gap-2 text-sm font-semibold text-brand hover:underline">
                <ArrowLeft aria-hidden="true" className="size-4" /> Back to sign in
              </Link>
              <h1 id="setup-heading" className="text-[28px] leading-tight font-semibold text-ink">Set up your account</h1>
              <p className="mt-2 text-sm text-ink-secondary">Use the email address and one-time setup password from your Clockit invitation.</p>
              <form className="mt-6 space-y-4" method="post" onSubmit={submit}>
                <fieldset disabled={saving} className="grid min-w-0 gap-4">
                  <label className="grid gap-1.5 text-sm font-medium">
                    Email
                    <Input className="h-11" name="email" type="email" autoComplete="username" required />
                  </label>
                  <label className="grid gap-1.5 text-sm font-medium">
                    One-time setup password
                    <Input className="h-11" name="temporary_password" type="password" autoComplete="one-time-code" maxLength={64} required />
                  </label>
                  <label className="grid gap-1.5 text-sm font-medium">
                    New password
                    <Input className="h-11" name="new_password" type="password" autoComplete="new-password" minLength={15} maxLength={128} aria-describedby="setup-password-hint" required />
                    <span id="setup-password-hint" className="font-normal text-ink-secondary">Use at least 15 characters.</span>
                  </label>
                  <label className="grid gap-1.5 text-sm font-medium">
                    Confirm new password
                    <Input className="h-11" name="confirm_password" type="password" autoComplete="new-password" maxLength={128} required />
                  </label>
                </fieldset>
                {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
                <Button className="btn-action w-full" type="submit" disabled={saving}>
                  {saving && <Loader2 className="animate-spin" aria-hidden="true" />}
                  {saving ? "Saving…" : "Set password"}
                </Button>
              </form>
            </>
          )}
        </section>
      </div>
    </main>
  )
}
