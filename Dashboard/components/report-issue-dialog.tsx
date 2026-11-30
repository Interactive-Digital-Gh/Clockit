"use client"

import { useId, useState, type FormEvent, type ReactElement } from "react"
import { toast } from "sonner"

import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog"
import { Label } from "@/components/ui/label"
import { api } from "@/lib/api"

export function ReportIssueDialog({
  source,
  trigger,
}: {
  source: "Dashboard" | "Traffic workspace"
  trigger: ReactElement
}) {
  const fieldId = useId()
  const [open, setOpen] = useState(false)
  const [details, setDetails] = useState("")
  const [sending, setSending] = useState(false)
  const [error, setError] = useState("")

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!details.trim() || sending) return
    setSending(true)
    setError("")
    try {
      await api.reportIssue(details.trim(), source)
      setDetails("")
      setOpen(false)
      toast.success("Issue report sent.")
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Couldn’t send the report. Try again.")
    } finally {
      setSending(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={(next) => { if (!sending) setOpen(next) }}>
      <DialogTrigger render={trigger} />
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Report an issue</DialogTitle>
          <DialogDescription>Tell us about an error, an issue, or a change you’d like to see.</DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} className="space-y-4">
          <div className="grid gap-2">
            <Label htmlFor={fieldId}>Details</Label>
            <textarea
              id={fieldId}
              className="min-h-32 w-full rounded-lg border bg-background px-3 py-2 text-sm"
              rows={5}
              maxLength={3000}
              required
              value={details}
              onChange={(event) => setDetails(event.target.value)}
            />
          </div>
          {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
          <DialogFooter>
            <Button type="submit" disabled={sending || !details.trim()}>
              {sending ? "Sending…" : "Send report"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
