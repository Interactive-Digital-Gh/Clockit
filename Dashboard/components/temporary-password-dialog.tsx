"use client"

import { useState, type FormEvent } from "react"
import { KeyRound, Loader2 } from "lucide-react"
import { toast } from "sonner"

import { Button } from "@/components/ui/button"
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { api, ApiError } from "@/lib/api"

export function TemporaryPasswordDialog() {
  const [open, setOpen] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState("")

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
      await api.changeTemporaryPassword(String(fields.get("current_password")), password)
    } catch (cause) {
      setError(cause instanceof ApiError ? cause.message : "Could not change your password. Try again.")
      setSaving(false)
      return
    }

    toast.success("Password changed. Sign in again with your new password.")
    await api.logout().catch(() => undefined)
    window.location.replace("/login")
  }

  return (
    <Dialog open={open} onOpenChange={(next) => {
      if (!saving) {
        setOpen(next)
        setError("")
      }
    }}>
      <DialogTrigger render={<Button variant="outline" />}>
        <KeyRound aria-hidden="true" /> Change password
      </DialogTrigger>
      <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-[420px]">
        <DialogHeader>
          <DialogTitle>Change password</DialogTitle>
          <DialogDescription>You’ll need to sign in again on your devices after changing your password.</DialogDescription>
        </DialogHeader>
        <form className="space-y-4" method="post" onSubmit={submit}>
          <fieldset disabled={saving} className="grid min-w-0 gap-4">
            <label className="grid gap-1.5 text-sm font-medium">
              Current password
              <Input className="h-11" name="current_password" type="password" autoComplete="current-password" maxLength={128} required />
            </label>
            <label className="grid gap-1.5 text-sm font-medium">
              New password
              <Input className="h-11" name="new_password" type="password" autoComplete="new-password" minLength={15} maxLength={128} aria-describedby="change-password-hint" required />
              <span id="change-password-hint" className="font-normal text-ink-secondary">Use at least 15 characters.</span>
            </label>
            <label className="grid gap-1.5 text-sm font-medium">
              Confirm new password
              <Input className="h-11" name="confirm_password" type="password" autoComplete="new-password" maxLength={128} required />
            </label>
          </fieldset>
          {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
          <DialogFooter>
            <DialogClose render={<Button variant="outline" disabled={saving} />}>Cancel</DialogClose>
            <Button type="submit" className="btn-action" disabled={saving}>
              {saving && <Loader2 className="animate-spin" aria-hidden="true" />}
              {saving ? "Saving…" : "Save password"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
