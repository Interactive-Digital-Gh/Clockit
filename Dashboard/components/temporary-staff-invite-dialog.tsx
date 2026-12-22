"use client"

import { useState, type FormEvent } from "react"
import { Loader2, MailPlus } from "lucide-react"
import { toast } from "sonner"

import { Button } from "@/components/ui/button"
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { api, ApiError, type TemporaryStaffDetails } from "@/lib/api"
import type { Agency, Employee } from "@/lib/types"

export function TemporaryStaffInviteDialog({ agencies, onCreated }: {
  agencies: Agency[]
  onCreated: (employee: Employee) => void
}) {
  const [open, setOpen] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState("")
  const activeAgencies = agencies.filter((agency) => agency.is_active)

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const fields = new FormData(event.currentTarget)
    const details: TemporaryStaffDetails = {
      name: String(fields.get("name")).trim(),
      email: String(fields.get("email")).trim(),
      employment_type: fields.get("employment_type") as TemporaryStaffDetails["employment_type"],
      agency_id: String(fields.get("agency_id")),
      access_ends_on: String(fields.get("access_ends_on")),
    }
    setError("")
    setSaving(true)
    try {
      const result = await api.createTemporaryStaff(details)
      setOpen(false)
      onCreated(result.employee)
      if (result.invitation_sent) toast.success("Account created and invitation sent.")
      else toast.warning("Account created. The email could not be sent. Retry from employee details.")
    } catch (cause) {
      setError(cause instanceof ApiError ? cause.message : "Could not create the temporary account. Try again.")
    } finally {
      setSaving(false)
    }
  }

  const selectClass = "h-11 w-full rounded-lg border border-input bg-card px-2.5 text-sm focus-visible:outline-ring"
  return (
    <Dialog open={open} onOpenChange={(next) => {
      if (!saving) {
        setOpen(next)
        setError("")
      }
    }}>
      <DialogTrigger render={<Button className="btn-action" />}>
        <MailPlus aria-hidden="true" /> Invite temporary staff
      </DialogTrigger>
      <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-[460px]">
        <DialogHeader>
          <DialogTitle>Invite temporary staff</DialogTitle>
          <DialogDescription>Clockit emails the person a one-time setup password so they can choose their own password.</DialogDescription>
        </DialogHeader>
        <form method="post" onSubmit={submit} className="space-y-4">
          <fieldset disabled={saving} className="grid min-w-0 gap-4">
            <label className="grid gap-1.5 text-sm font-medium">
              Full name
              <Input className="h-11" name="name" maxLength={160} required autoComplete="off" />
            </label>
            <label className="grid gap-1.5 text-sm font-medium">
              Personal email
              <Input className="h-11" name="email" type="email" required autoComplete="off" />
            </label>
            <div className="grid gap-4 sm:grid-cols-2">
              <label className="grid min-w-0 gap-1.5 text-sm font-medium">
                Placement type
                <select className={selectClass} name="employment_type" required defaultValue="">
                  <option value="" disabled>Select type</option>
                  <option>Intern</option>
                  <option>National Service</option>
                  <option>Security Officer</option>
                </select>
              </label>
              <label className="grid min-w-0 gap-1.5 text-sm font-medium">
                Agency
                <select className={selectClass} name="agency_id" required defaultValue="">
                  <option value="" disabled>Select agency</option>
                  {activeAgencies.map((agency) => <option key={agency.id} value={agency.id}>{agency.name}</option>)}
                </select>
              </label>
            </div>
            <label className="grid gap-1.5 text-sm font-medium">
              Last day of access
              <Input className="h-11" name="access_ends_on" type="date" min={new Date().toISOString().slice(0, 10)} required />
              <span className="font-normal text-ink-secondary">Access ends at midnight Ghana time after this date.</span>
            </label>
          </fieldset>
          {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
          <DialogFooter>
            <DialogClose render={<Button variant="outline" disabled={saving} />}>Cancel</DialogClose>
            <Button className="btn-action" type="submit" disabled={saving || !activeAgencies.length}>
              {saving && <Loader2 className="animate-spin" aria-hidden="true" />}
              {saving ? "Sending…" : "Create and send invite"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
