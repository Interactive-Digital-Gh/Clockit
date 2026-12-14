"use client"

import { useEffect, useId, useState, type ReactNode } from "react"
import { format, isSameDay, subDays } from "date-fns"
import { ClockitLogo } from "@/components/clockit-logo"
import { Clock, Loader2, Megaphone, Smartphone, TriangleAlert, User } from "lucide-react"
import { toast } from "sonner"

import { PageHeader } from "@/components/ui/page-header"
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
import { FilterChip, SectionCard, SectionHeader, TonePill } from "@/components/ui/section-card"
import { RequireRole } from "@/components/require-role"
import { useEmployees } from "@/hooks/use-attendance"
import { api, ApiError } from "@/lib/api"
import { activeRoster } from "@/lib/attendance-insights"
import { cn, formatDate, DATE_FORMATS, pluralize } from "@/lib/utils"
import { ADMIN_ROLES, type AdminNotification } from "@/lib/types"

const MESSAGE_LIMIT = 500

export default function NotificationsPage() {
  return (
    <RequireRole allowed={ADMIN_ROLES}>
      {(profile) => <NotificationsPageContent enabled={profile.announcements_enabled === true} />}
    </RequireRole>
  )
}

function localDatetimeNowFloor(): string {
  const now = new Date(Date.now() - new Date().getTimezoneOffset() * 60000)
  return now.toISOString().slice(0, 16)
}

function announcementWhen(item: AdminNotification, now: Date): string {
  const iso = item.sent_at ?? item.scheduled_for ?? item.created_at
  const date = new Date(iso)
  if (item.status === "scheduled") return `scheduled for ${format(date, "d MMM, HH:mm")}`
  if (isSameDay(date, now)) return "today"
  if (isSameDay(date, subDays(now, 1))) return "yesterday"
  return format(date, "d MMM")
}

function AnnouncementStatus({ item, paused }: { item: AdminNotification; paused: boolean }) {
  if (item.status === "scheduled" && paused) return <TonePill tone="neutral">On hold</TonePill>
  if (item.status === "scheduled") return <TonePill tone="info">Scheduled</TonePill>
  if (item.status === "canceled") return <TonePill tone="neutral">Canceled</TonePill>
  return (
    <span className="shrink-0 text-xs leading-4 font-semibold tracking-[0.2px] text-ink-secondary tabular-nums">
      {item.recipient_count ?? 0} {pluralize(item.recipient_count ?? 0, "device")}
    </span>
  )
}

const fieldLabel = "text-[13px] leading-[18px] font-semibold tracking-[0.1px] text-ink"
const fieldBase =
  "w-full rounded-2xl border border-line px-4 text-base leading-6 text-ink outline-none transition-shadow placeholder:text-ink-tertiary focus-visible:border-brand focus-visible:shadow-[0_0_0_4px_rgba(33,75,146,0.15)]"

function NotificationsPageContent({ enabled }: { enabled: boolean }) {
  const [now] = useState(() => new Date())
  const [history, setHistory] = useState<AdminNotification[] | null>(null)
  const [loadError, setLoadError] = useState(false)

  useEffect(() => {
    let current = true
    api.announcementHistory()
      .then((data) => { if (current) setHistory(data) })
      .catch(() => { if (current) setLoadError(true) })
    return () => { current = false }
  }, [])

  const handleCancel = async (id: string) => {
    try {
      await api.cancelNotification(id)
      setHistory((prev) => prev && prev.map((n) => n.id === id ? { ...n, status: "canceled" } : n))
      toast.success("Announcement canceled")
    } catch (error) {
      toast.error(error instanceof ApiError ? error.message : "Failed to cancel")
    }
  }

  const historyCard = (enabled || !!history?.length) && (
    <SectionCard className="p-6">
      <SectionHeader icon={Clock} title="Announcement history" />
      <ul className="mt-6 max-h-[420px] overflow-y-auto">
        {history?.map((item) => (
          <li key={item.id} className="flex items-center justify-between gap-4 border-t border-line py-4">
            <div className="min-w-0">
              <p className="truncate text-base leading-6 font-medium text-ink" title={item.body}>
                {item.title}
              </p>
              <p className="truncate pt-0.5 text-[13px] leading-[18px] tracking-[0.1px] text-ink-tertiary">
                All agencies · {announcementWhen(item, now)}
              </p>
            </div>
            <div className="flex shrink-0 items-center gap-2">
              <AnnouncementStatus item={item} paused={!enabled} />
              {item.status === "scheduled" && (
                <Button variant="outline" size="sm" onClick={() => handleCancel(item.id)}>
                  Cancel
                </Button>
              )}
            </div>
          </li>
        ))}
        {!history?.length && (
          <li className="border-t border-line py-10 text-center text-sm text-ink-tertiary">
            {loadError ? "History is temporarily unavailable." : history ? "No announcements yet." : "Loading…"}
          </li>
        )}
      </ul>
    </SectionCard>
  )

  return (
    <div className="flex flex-col gap-4">
      <PageHeader title="Announcements" description={enabled ? "Send updates to staff in the Clockit app" : undefined} className="pb-1" />
      {!enabled && (
        <section aria-labelledby="announcement-availability" className="flex items-center gap-4 rounded-[24px] border border-brand/15 bg-brand-subtle px-5 py-5 sm:px-6">
          <span className="grid size-11 shrink-0 place-items-center rounded-[14px] bg-card text-brand">
            <Smartphone aria-hidden="true" className="size-[22px]" />
          </span>
          <div>
            <h2 id="announcement-availability" className="text-lg leading-6 font-semibold text-brand">Announcements are coming soon</h2>
            <p id="announcement-launch-note" className="mt-1 text-sm leading-5 text-ink-secondary">
              You’ll be able to send and schedule updates to staff when the Clockit mobile app launches.
            </p>
          </div>
        </section>
      )}
      <AnnouncementComposer enabled={enabled} onCreated={(item) => setHistory((prev) => [item, ...(prev ?? [])])}>
        {historyCard}
      </AnnouncementComposer>
    </div>
  )
}

function AnnouncementComposer({ enabled, children, onCreated }: {
  enabled: boolean
  children: ReactNode
  onCreated: (item: AdminNotification) => void
}) {
  const titleId = useId()
  const bodyId = useId()
  const [title, setTitle] = useState("")
  const [body, setBody] = useState("")
  const [mode, setMode] = useState<"now" | "later">("now")
  const [scheduledFor, setScheduledFor] = useState("")
  const [confirmOpen, setConfirmOpen] = useState(false)
  const [sending, setSending] = useState(false)

  const { employees } = useEmployees(enabled)
  const reach = activeRoster(employees).length

  const canSubmit = enabled && title.trim().length > 0 && body.trim().length > 0 && (mode === "now" || scheduledFor.trim().length > 0)

  const handleSend = async () => {
    if (!canSubmit || sending) return
    setSending(true)
    try {
      const created = await api.sendNotification({
        title: title.trim(),
        body: body.trim(),
        scheduled_for: mode === "later" ? new Date(scheduledFor).toISOString() : null,
      })
      toast.success(
        created.status === "sent"
          ? `Sent to ${created.recipient_count ?? 0} ${pluralize(created.recipient_count ?? 0, "device")}`
          : `Scheduled for ${formatDate(created.scheduled_for, DATE_FORMATS.DATETIME)}`
      )
      setTitle("")
      setBody("")
      setMode("now")
      setScheduledFor("")
      setConfirmOpen(false)
      onCreated(created)
    } catch (error) {
      toast.error(error instanceof ApiError ? error.message : "Failed to send announcement")
    } finally {
      setSending(false)
    }
  }

  return (
    <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
      <SectionCard className={cn("p-6", !enabled && "bg-card/65 shadow-none")}>
        <fieldset disabled={!enabled} aria-label="New announcement" aria-describedby={enabled ? undefined : "announcement-launch-note"}
          className="min-w-0 disabled:opacity-70">
          <SectionHeader icon={Megaphone} title="New announcement" />

          <label htmlFor={titleId} className={`${fieldLabel} block pt-8`}>
            Title
          </label>
          <input
            id={titleId}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Office closed on Friday"
            className={`${fieldBase} mt-2 h-14 bg-card`}
          />

          <label htmlFor={bodyId} className={`${fieldLabel} block pt-6`}>
            Message
          </label>
          <textarea
            id={bodyId}
            value={body}
            onChange={(e) => setBody(e.target.value)}
            maxLength={MESSAGE_LIMIT}
            placeholder="Give the details people need."
            className={`${fieldBase} mt-2 h-[180px] resize-none bg-canvas py-3.5`}
          />
          <p className="pt-2 text-right text-[13px] leading-[18px] tracking-[0.1px] text-ink-tertiary tabular-nums">
            {body.length} of {MESSAGE_LIMIT} characters
          </p>

          <p className={`${fieldLabel} pt-4`}>Send to</p>
          <div className="flex flex-wrap gap-2 pt-2.5">
            <FilterChip active tabIndex={-1} className="pointer-events-none">
              All agencies
            </FilterChip>
          </div>
          {enabled && (
            <p className="pt-3 text-[13px] leading-[18px] tracking-[0.1px] text-ink-tertiary">
              Reaches up to {reach} {pluralize(reach, "person", "people")}, as a notification on every phone signed in to Clockit
            </p>
          )}

          <p className={`${fieldLabel} mt-6 border-t border-line pt-5`}>When</p>
          <div className="flex flex-wrap items-center gap-2 pt-2.5">
            <FilterChip active={mode === "now"} onClick={() => setMode("now")}>
              Send now
            </FilterChip>
            <FilterChip active={mode === "later"} onClick={() => setMode("later")}>
              Schedule
            </FilterChip>
            {mode === "later" && (
              <input
                type="datetime-local"
                aria-label="Send at"
                value={scheduledFor}
                onChange={(e) => setScheduledFor(e.target.value)}
                min={localDatetimeNowFloor()}
                className="ml-1 h-8 rounded-full border border-line bg-card px-3 text-xs font-semibold text-ink outline-none focus-visible:border-brand focus-visible:shadow-[0_0_0_4px_rgba(33,75,146,0.15)]"
              />
            )}
          </div>

          <div className="flex justify-end pt-6">
            <Dialog open={enabled && confirmOpen} onOpenChange={setConfirmOpen}>
              <DialogTrigger render={<Button className="h-[52px] px-[18px]" disabled={!canSubmit} />}>
                {!enabled ? "Send announcement" : mode === "now" ? `Send to ${reach} ${pluralize(reach, "person", "people")}` : "Schedule announcement"}
              </DialogTrigger>
              <DialogContent>
                <DialogHeader>
                  <DialogTitle className="flex items-center gap-2">
                    <TriangleAlert className="h-5 w-5 text-warning-solid" />
                    {mode === "now" ? "Send this to every employee now?" : "Schedule this announcement?"}
                  </DialogTitle>
                  <DialogDescription className="pt-2">
                    {mode === "now"
                      ? "This goes out immediately to every registered device. It can't be recalled once sent."
                      : `This is sent automatically at ${scheduledFor ? new Date(scheduledFor).toLocaleString() : "the scheduled time"}. You can cancel it any time before then.`}
                  </DialogDescription>
                </DialogHeader>
                <div className="rounded-2xl border border-line bg-canvas px-4 py-3">
                  <p className="text-sm font-medium text-ink">{title || "(no title)"}</p>
                  <p className="text-sm whitespace-pre-wrap text-ink-secondary">{body || "(no message)"}</p>
                </div>
                <DialogFooter>
                  <Button variant="outline" onClick={() => setConfirmOpen(false)} disabled={sending}>
                    Cancel
                  </Button>
                  <Button onClick={handleSend} disabled={sending}>
                    {sending ? (
                      <>
                        <Loader2 className="h-4 w-4 animate-spin" />
                        {mode === "now" ? "Sending…" : "Scheduling…"}
                      </>
                    ) : mode === "now" ? (
                      "Yes, send now"
                    ) : (
                      "Yes, schedule it"
                    )}
                  </Button>
                </DialogFooter>
              </DialogContent>
            </Dialog>
          </div>
        </fieldset>
      </SectionCard>

      <div className="flex flex-col gap-4">
        <SectionCard className={cn("p-6", !enabled && "bg-card/65 shadow-none [&>*]:opacity-70")}>
          <SectionHeader icon={User} title="Preview" />
          <div className="relative mx-auto mt-7 h-[380px] w-[248px] max-w-full overflow-hidden rounded-[30px] border border-line bg-canvas shadow-[0_16px_32px_-10px_rgba(33,75,146,0.12)]">
            <div aria-hidden="true" className="absolute -top-[131px] -left-[61px] h-[200px] w-[360px] rounded-full bg-brand-200/60 blur-[40px]" />
            <ClockitLogo className="relative flex px-[15px] pt-[21px] text-sm" />
            <div className="relative mx-[15px] mt-[26px] min-h-[212px] rounded-[18px] bg-card p-3.5 shadow-[0_8px_20px_-6px_rgba(33,75,146,0.1)]">
              <div className="flex items-center gap-2">
                <span className="flex size-8 items-center justify-center rounded-[10px] bg-brand-subtle">
                  <Megaphone className="size-[18px] text-brand" aria-hidden="true" />
                </span>
                <span className="text-xs leading-4 tracking-[0.2px] text-ink-tertiary">
                  From HR · {mode === "later" && scheduledFor ? formatDate(new Date(scheduledFor).toISOString(), DATE_FORMATS.DATETIME) : "now"}
                </span>
              </div>
              <p className="line-clamp-2 pt-3 text-sm leading-5 font-medium break-words text-ink">
                {title || "Your title shows here"}
              </p>
              <p className="line-clamp-5 pt-2 text-[13px] leading-[18px] tracking-[0.1px] break-words whitespace-pre-wrap text-ink-secondary">
                {body || "The message appears below it, the way staff will see it on their phone."}
              </p>
            </div>
            <div className="absolute inset-x-[15px] bottom-[21px] flex h-[42px] items-center justify-center rounded-full bg-brand text-xs leading-4 font-semibold tracking-[0.2px] text-white">
              Got it
            </div>
          </div>
        </SectionCard>

        {children}
      </div>
    </div>
  )
}
