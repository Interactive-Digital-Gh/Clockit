"use client"

import { useEffect, useId, useState, type FormEvent, type ReactElement } from "react"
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
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { api, type IssueCategory } from "@/lib/api"

const ISSUE_LABELS: Record<IssueCategory, string> = {
  technical: "Technical issue or feedback",
  missed_scan: "Missed scan",
  late_arrival: "Late arrival",
  time_correction: "Time correction",
}

export function ReportIssueDialog({
  source,
  trigger,
}: {
  source: "Dashboard" | "Traffic workspace"
  trigger: ReactElement
}) {
  const fieldId = useId()
  const [open, setOpen] = useState(false)
  const [category, setCategory] = useState<IssueCategory>("technical")
  const [drafts, setDrafts] = useState({ tech: "", hr: "" })
  const [hrAvailable, setHrAvailable] = useState<boolean | null>(null)
  const [sending, setSending] = useState(false)
  const [error, setError] = useState("")
  const attendance = category !== "technical"
  const destination = attendance ? "hr" : "tech"
  const details = drafts[destination]
  const canSend = !sending && !!details.trim() && (!attendance || hrAvailable === true)

  useEffect(() => {
    if (!open) return
    let current = true
    api.issueOptions()
      .then((options) => { if (current) setHrAvailable(options.attendance_available) })
      .catch(() => { if (current) setHrAvailable(false) })
    return () => { current = false }
  }, [open])

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!canSend) return
    setSending(true)
    setError("")
    try {
      await api.reportIssue(details.trim(), source, category)
      setDrafts((current) => ({ ...current, [destination]: "" }))
      setOpen(false)
      toast.success(attendance ? "Attendance request sent to Group HR." : "Issue report sent.")
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Couldn’t send the report. Try again.")
    } finally {
      setSending(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={(next) => {
      if (sending) return
      if (next) {
        setHrAvailable(null)
        setError("")
      }
      setOpen(next)
    }}>
      <DialogTrigger render={trigger} />
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Report an issue</DialogTitle>
          <DialogDescription>Choose the type of issue you’re reporting.</DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} className="space-y-4">
          <div className="grid gap-2">
            <Label htmlFor={`${fieldId}-category`}>Issue type</Label>
            <Select<IssueCategory> value={category} disabled={sending} onValueChange={(value) => {
              if (value) setCategory(value)
              setError("")
            }}>
              <SelectTrigger id={`${fieldId}-category`} className="w-full">
                <SelectValue>{() => ISSUE_LABELS[category]}</SelectValue>
              </SelectTrigger>
              <SelectContent alignItemWithTrigger={false}>
                {Object.entries(ISSUE_LABELS).map(([value, label]) => (
                  <SelectItem key={value} value={value}>{label}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          {attendance && (
            <div className="space-y-1 text-sm text-muted-foreground">
              <p>Include the shift date, expected and actual times, work location, and what happened.</p>
              <p role="status">
                {hrAvailable === true ? "This request goes to Group HR."
                  : hrAvailable === null ? "Checking Group HR reporting availability…"
                  : "Group HR reporting is awaiting a confirmed email address."}
              </p>
            </div>
          )}
          <div className="grid gap-2">
            <Label htmlFor={fieldId}>Details</Label>
            <textarea
              id={fieldId}
              className="min-h-32 w-full rounded-lg border bg-background px-3 py-2 text-sm"
              rows={5}
              maxLength={3000}
              required
              disabled={sending}
              value={details}
              onChange={(event) => setDrafts((current) => ({ ...current, [destination]: event.target.value }))}
            />
          </div>
          {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
          <DialogFooter>
            <Button type="submit" disabled={!canSend}>
              {sending ? "Sending…" : attendance ? "Send to Group HR" : "Send report"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
