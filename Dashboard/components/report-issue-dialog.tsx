"use client"

import { useEffect, useId, useState, type FormEvent, type ReactElement } from "react"
import { CircleAlert, Clock3, ClockAlert, Info, Loader2, MessageSquareText, ScanLine, Send, SlidersHorizontal, X, type LucideIcon } from "lucide-react"
import { toast } from "sonner"

import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog"
import { Label } from "@/components/ui/label"
import { api, type IssueCategory } from "@/lib/api"
import { cn } from "@/lib/utils"

const ISSUE_TYPES: { value: IssueCategory; label: string; icon: LucideIcon }[] = [
  { value: "general", label: "App issue or feedback", icon: MessageSquareText },
  { value: "missed_scan", label: "Missed scan", icon: ScanLine },
  { value: "late_arrival", label: "Late arrival", icon: ClockAlert },
  { value: "time_correction", label: "Time correction", icon: Clock3 },
  { value: "technical", label: "Technical / app issue", icon: SlidersHorizontal },
]
const DETAILS_LIMIT = 3000

export function ReportIssueDialog({
  source,
  trigger,
  initialCategory = "general",
}: {
  source: "Dashboard"
  trigger: ReactElement
  initialCategory?: IssueCategory
}) {
  const fieldId = useId()
  const [open, setOpen] = useState(false)
  const [category, setCategory] = useState<IssueCategory>(initialCategory)
  const [drafts, setDrafts] = useState({ tech: "", hr: "" })
  const [hrAvailable, setHrAvailable] = useState<boolean | null>(null)
  const [sending, setSending] = useState(false)
  const [error, setError] = useState("")
  const attendance = ["missed_scan", "late_arrival", "time_correction"].includes(category)
  const destination = category === "technical" ? "tech" : "hr"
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
      toast.success(category === "technical" ? "Technical report sent to Blaise, Felix and Tools." : "Report sent to Marion, Grace-Maud and Tools.")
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
      <DialogContent showCloseButton={false} className="block max-h-[calc(100dvh-1.5rem)] overflow-y-auto overscroll-contain rounded-[28px] bg-card p-0 text-ink shadow-2xl ring-line transition-none sm:max-w-[520px]">
        <DialogHeader className="surface-ink relative flex-row items-center gap-3 rounded-t-[27px] px-5 py-5 pr-16 text-white sm:px-7 sm:py-6 sm:pr-16">
          <span aria-hidden="true" className="grid size-11 shrink-0 place-items-center rounded-[14px] border border-white/25 bg-white/10">
            <MessageSquareText className="size-[22px]" />
          </span>
          <div>
            <DialogTitle className="text-2xl leading-8 font-semibold tracking-tight">Report an issue</DialogTitle>
            <DialogDescription className="mt-0.5 text-sm leading-5 text-white/85">Get help with Clockit or your attendance.</DialogDescription>
          </div>
          <DialogClose
            aria-label="Close"
            disabled={sending}
            className="absolute top-3 right-3 grid size-10 place-items-center rounded-full text-white/85 outline-none hover:bg-white/15 focus-visible:ring-2 focus-visible:ring-white sm:top-4 sm:right-4"
          >
            <X aria-hidden="true" className="size-[18px]" />
          </DialogClose>
        </DialogHeader>
        <form onSubmit={submit}>
          <div className="space-y-5 px-5 py-5 sm:px-7 sm:py-6">
            <fieldset disabled={sending}>
              <legend className="mb-2.5 text-sm font-semibold">Issue type</legend>
              <div className="grid gap-2 min-[360px]:grid-cols-2">
                {ISSUE_TYPES.map(({ value, label, icon: Icon }) => (
                  <label key={value} className={cn(
                    "flex min-h-12 cursor-pointer items-center gap-2.5 rounded-2xl border px-3 py-2.5 text-sm leading-[18px] font-medium transition-colors has-focus-visible:ring-3 has-focus-visible:ring-brand/40 has-disabled:cursor-default",
                    category === value ? "border-brand bg-brand-subtle text-brand" : "border-line bg-card text-ink-secondary hover:border-line-strong hover:bg-canvas"
                  )}>
                    <Icon aria-hidden="true" className="size-[18px] shrink-0 min-[360px]:max-[440px]:hidden" />
                    <span className="flex-1">{label}</span>
                    <input
                      type="radio"
                      name={`${fieldId}-category`}
                      value={value}
                      checked={category === value}
                      onChange={() => {
                        setCategory(value)
                        setError("")
                      }}
                      className="size-3.5 shrink-0 accent-brand"
                    />
                  </label>
                ))}
              </div>
            </fieldset>
            <div className="space-y-2">
              <div className="flex items-baseline justify-between gap-2">
                <Label htmlFor={fieldId} className="text-sm font-semibold">Details</Label>
                <span className="text-xs text-ink-tertiary tabular-nums">
                  {details.length.toLocaleString("en-US")} / {DETAILS_LIMIT.toLocaleString("en-US")}
                  <span className="sr-only"> characters</span>
                </span>
              </div>
              {attendance && (
                <p id={`${fieldId}-hint`} className="text-[13px] leading-[18px] text-ink-secondary">
                  Include your shift date, expected and actual times, work location, and what happened.
                </p>
              )}
              <textarea
                id={fieldId}
                aria-describedby={attendance ? `${fieldId}-hint` : undefined}
                placeholder={attendance ? "Describe what happened during your shift…" : "What happened, or what could work better?"}
                className="block min-h-24 w-full resize-y rounded-2xl border border-line-strong bg-canvas px-4 py-3 text-base leading-6 text-ink outline-none placeholder:text-ink-tertiary focus:border-brand focus:ring-3 focus:ring-brand/15 sm:text-sm"
                rows={4}
                maxLength={DETAILS_LIMIT}
                required
                disabled={sending}
                value={details}
                onChange={(event) => setDrafts((current) => ({ ...current, [destination]: event.target.value }))}
              />
            </div>
            <p role="status" className={cn("flex items-start gap-2 rounded-2xl px-3.5 py-3 text-[13px] leading-[18px]",
                attendance && hrAvailable === false ? "bg-warning-bg text-warning-text" : "bg-brand-subtle text-brand")}>
                <Info aria-hidden="true" className="size-4 shrink-0" />
                {category === "technical" ? "This report goes to Blaise, Felix and Tools."
                  : !attendance || hrAvailable === true ? "This report goes to Marion, Grace-Maud and Tools."
                  : hrAvailable === null ? "Checking report availability…"
                  : "Couldn’t check report availability. Close and reopen this form to retry."}
            </p>
            {error && (
              <p role="alert" className="flex items-start gap-2.5 rounded-2xl bg-danger-bg px-3.5 py-3 text-sm leading-5 text-danger-text">
                <CircleAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
                {error}
              </p>
            )}
          </div>
          <div className="flex items-center justify-end gap-2 border-t border-line px-5 py-4 sm:px-7">
            <DialogClose render={<Button type="button" variant="outline" size="lg" />} disabled={sending}>Cancel</DialogClose>
            <Button type="submit" size="lg" className="btn-action" disabled={!canSend}>
              {sending ? <Loader2 aria-hidden="true" className="animate-spin" /> : <Send aria-hidden="true" />}
              {sending ? "Sending…" : category === "technical" ? "Send to IT" : "Send report"}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  )
}
