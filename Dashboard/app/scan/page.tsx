"use client"

import { use, useCallback, useEffect, useState, type ReactNode } from "react"
import Link from "next/link"
import { format } from "date-fns"
import { Calendar, Check, ChevronRight } from "lucide-react"
import { toast } from "sonner"

import { ClockitLogo } from "@/components/clockit-logo"
import { LateReason } from "@/components/late-reason"
import { WorkLocationNote } from "@/components/work-location-note"
import { SecurityShiftCheckIns } from "@/components/security-shift-check-ins"
import { ClockDial } from "@/components/clock-dial"
import { ReportIssueDialog } from "@/components/report-issue-dialog"
import { AccountMenu } from "@/components/account-menu"
import { api, ApiError } from "@/lib/api"
import { SHIFT_START_LABEL, SHIFT_START_MINUTES, dateKey } from "@/lib/attendance-insights"
import { effectiveMode, plannedShift } from "@/lib/report-locations"
import { cn } from "@/lib/utils"
import { getLocation } from "@/lib/geolocation"
import { useProfile } from "@/hooks/use-profile"
import type { AttendanceRecord, PersonalSchedule } from "@/lib/types"

import { reportDiagnostic } from "@/lib/client-diagnostics"

type Status = "loading" | "expired" | "ready" | "clocking-in" | "done" | "already-in" | "clocking-out" | "clocked-out" | "finished"

const clock = (value: Date | string) => format(new Date(value), "HH:mm")

/** "8h 36m", or "36m" inside the first hour. */
function duration(totalMinutes: number): string {
  const minutes = Math.max(0, Math.round(totalMinutes))
  return minutes < 60 ? `${minutes}m` : `${Math.floor(minutes / 60)}h ${String(minutes % 60).padStart(2, "0")}m`
}

/** The same span written out for a sentence: "2 minutes", "1h 12m". */
function spell(minutes: number): string {
  return minutes < 60 ? `${minutes} minute${minutes === 1 ? "" : "s"}` : duration(minutes)
}

/** Minutes on site today: every finished visit plus the one still open. */
function minutesWorked(record: AttendanceRecord, now: Date): number {
  const visits = record.sessions?.length
    ? record.sessions
    : [{ clock_in_time: record.clock_in_time, clock_out_time: record.clock_out_time }]
  const total = visits.reduce(
    (sum, visit) => sum + (visit.clock_out_time ? new Date(visit.clock_out_time).getTime() : now.getTime()) - new Date(visit.clock_in_time).getTime(),
    0
  )
  return total / 60_000
}

function greeting(now: Date, name: string): string {
  const hour = now.getHours()
  const hello = hour < 12 ? "Morning" : hour < 17 ? "Good afternoon" : "Good evening"
  return name ? `${hello}, ${name}` : hello
}

const dialLabel = "text-[13px] leading-[18px] tracking-[0.1px] text-ink-secondary"
const actionButton =
  "flex h-[60px] w-full cursor-pointer items-center justify-center rounded-full text-sm leading-5 font-semibold tracking-[0.1px] transition-colors outline-none focus-visible:ring-3 focus-visible:ring-ring/40 disabled:cursor-default disabled:opacity-70"
const primaryAction = cn(
  actionButton,
  "bg-brand text-white shadow-[0_12px_28px_-10px_rgba(33,75,146,0.28),inset_0_1px_0_rgba(255,255,255,0.22)] hover:bg-brand-700"
)

function DialTime({ top, value, bottom }: { top: ReactNode; value: string; bottom: ReactNode }) {
  // "12h 17m" is too wide for the face at full size.
  const long = value.length > 6
  return (
    <>
      <p className={cn(dialLabel, "mt-[76px]")}>{top}</p>
      <p
        className={cn(
          "mt-2.5 h-[88px] font-extralight whitespace-nowrap text-ink",
          // Line height goes last: a text size after it would reset it.
          long ? "text-[68px] tracking-[-2px]" : "text-[88px] tracking-[-2.64px]",
          "leading-[88px]"
        )}
      >
        {value}
      </p>
      <p className={cn(dialLabel, "mt-2.5")}>{bottom}</p>
    </>
  )
}

function AttendanceLink() {
  return (
    <Link
      href="/my-attendance"
      className="mt-3 flex items-center gap-1.5 rounded text-[13px] leading-[18px] font-semibold tracking-[0.1px] text-brand outline-none hover:underline focus-visible:ring-3 focus-visible:ring-ring/40"
    >
      See my attendance
      <ChevronRight aria-hidden="true" className="size-3.5" />
    </Link>
  )
}

/** The dark confirmation bar that takes the button's place once a tap has gone through. */
function Confirmation({ children }: { children: ReactNode }) {
  return (
    <p
      role="status"
      className="flex h-[60px] w-full items-center gap-3 rounded-full bg-inverse px-5 text-sm leading-5 font-medium text-white shadow-[0_10px_24px_-8px_rgba(20,20,26,0.18)]"
    >
      <span className="flex size-6 items-center justify-center rounded-full border-2 border-white/70">
        <Check aria-hidden="true" className="size-3.5" strokeWidth={3} />
      </span>
      {children}
    </p>
  )
}

/** Where the front-desk QR code actually sends you. Not public — this route
 * stays behind the normal auth gate (Dashboard/proxy.ts), so an
 * unauthenticated scan is bounced to /login?next=/scan?t=... and lands back
 * here right after signing in. Requires one tap to actually clock in — never
 * automatic on load. */
export default function ScanPage({ searchParams }: { searchParams: Promise<{ t?: string }> }) {
  const { t } = use(searchParams)
  const { profile } = useProfile()
  const [status, setStatus] = useState<Status>("loading")
  const [today, setToday] = useState<AttendanceRecord | null>(null)
  const [now, setNow] = useState<Date | null>(null)
  const [plan, setPlan] = useState<PersonalSchedule | null>(null)
  const [checkingIn, setCheckingIn] = useState(false)

  useEffect(() => {
    let cancelled = false

    async function run() {
      const [todayRecord, personalPlan] = await Promise.all([
        api.myToday().catch(() => null),
        api.mySchedule().catch(() => null),
      ])
      if (cancelled) return
      setToday(todayRecord)
      setPlan(personalPlan)
      if (todayRecord && !todayRecord.clock_out_time) {
        setStatus("already-in")
        return
      }

      // If this link carries a code, check it's still the live one for an
      // early heads-up; the server also validates it at clock-in.
      if (t) {
        const expected = await api.qrDisplay().catch(() => null)
        if (cancelled) return
        const expectedT = expected ? new URL(expected.token, window.location.origin).searchParams.get("t") : null
        if (expectedT && expectedT !== t) {
          setStatus("expired")
          return
        }
      }

      if (todayRecord) {
        // Already been and gone today. Coming back in is still one tap away.
        setStatus("finished")
        return
      }

      reportDiagnostic("scan_ready")
      setStatus("ready")
    }

    run()
    return () => {
      cancelled = true
    }
  }, [t])

  // The clock starts after mount so the server-rendered page carries no time of its own.
  useEffect(() => {
    const tick = () => setNow(new Date())
    const first = setTimeout(tick, 0)
    const id = setInterval(tick, 5000)
    return () => {
      clearTimeout(first)
      clearInterval(id)
    }
  }, [])

  const handleClockOut = useCallback(async () => {
    setStatus("clocking-out")
    try {
      const record = await api.myClockOut()
      setToday(record)
      setStatus("clocked-out")
    } catch (error: unknown) {
      toast.error(error instanceof ApiError ? error.message : "Could not clock out — try again.")
      setStatus("already-in")
    }
  }, [])

  const handleClockIn = useCallback(async (returnTo: Status) => {
    setStatus("clocking-in")
    try {
      const location = t ? {} : await getLocation()
      const record = await api.myClockIn({ ...location, ...(t ? { qr_token: `${window.location.origin}/scan?t=${encodeURIComponent(t)}` } : {}) })
      setToday(record)
      setStatus("done")
    } catch (error: unknown) {
      toast.error(error instanceof ApiError ? error.message : "Could not clock in — try again.")
      setStatus(error instanceof ApiError && error.status === 409 && t ? "expired" : returnTo)
    }
  }, [t])

  async function handleShiftCheckIn() {
    setCheckingIn(true)
    try {
      const location = t ? {} : await getLocation()
      const record = await api.myClockIn({
        ...location, shift_check_in: true,
        ...(t ? { qr_token: `${window.location.origin}/scan?t=${encodeURIComponent(t)}` } : {}),
      })
      setToday(record)
      toast.success("Shift check-in recorded")
    } catch (error) {
      toast.error(error instanceof ApiError ? error.message : "Could not record your shift check-in.")
    } finally {
      setCheckingIn(false)
    }
  }

  const firstName = profile?.full_name?.trim().split(/\s+/)[0] ?? ""
  const activeSession = today?.sessions?.find((visit) => !visit.clock_out_time) ?? today
  const agency = activeSession?.location_verified ? today?.employee?.agency?.name ?? plan?.agency : null
  const returning = today != null
  const minuteOfDay = now ? now.getHours() * 60 + now.getMinutes() : 0
  const hours = now ? plannedShift(plan, dateKey(now)) : undefined
  const startLabel = hours?.start ?? SHIFT_START_LABEL
  const shiftStart = hours ? Number(hours.start.slice(0, 2)) * 60 + Number(hours.start.slice(3)) : SHIFT_START_MINUTES
  const lateBy = minuteOfDay - shiftStart
  const lateNow = !returning && lateBy > (hours ? 5 : 0)
  // A scheduled home day, opened without a front-desk code. Scanning the code at the office is an office day.
  const mode = !t && now ? effectiveMode(plan, dateKey(now)) : undefined
  const fromHome = mode === "remote"
  const offsite = mode === "off_site"
  const holiday = mode === "off" && now && plan?.public_holidays?.[dateKey(now)]
  const notePending = today?.work_location_note_required && !today.work_location_note
  const worked = today && now ? duration(minutesWorked(today, now)) : "—"

  let dial: ReactNode
  let title: ReactNode
  let detail: ReactNode = null
  let link = false
  let action: ReactNode = null

  if (status === "expired") {
    dial = (
      <ClockDial muted>
        <p className="mt-[60px] flex items-center gap-1.5 rounded-full bg-danger-bg py-[5px] pr-3 pl-2.5 text-[13px] leading-[18px] tracking-[0.1px] text-danger-text">
          <span aria-hidden="true" className="size-2 rounded-full bg-alert" />
          Code expired
        </p>
        <p className="mt-9 text-5xl leading-none font-extralight tracking-[-1.44px] text-[#a0a0a8]">Scan again</p>
        <p className="mt-[29px] text-[13px] leading-[18px] tracking-[0.1px] text-[#a0a0a8]">at reception</p>
      </ClockDial>
    )
    title = <span className="text-danger-text">This QR code has expired</span>
    detail = <span role="alert">Scan the current QR code on the kiosk at reception, then tap Clock in. Refreshing this page won’t renew the code.</span>
    action = (
      <div className="grid gap-3">
        <Link href="/scan" className={primaryAction}>Go to clock-in</Link>
        <ReportIssueDialog
          source="Dashboard"
          initialCategory="missed_scan"
          trigger={
            <button type="button" className={cn(actionButton, "border border-line-strong bg-white text-ink hover:bg-canvas")}>
              Contact HR
            </button>
          }
        />
      </div>
    )
  } else if (status === "already-in" || status === "clocking-out") {
    dial = (
      <ClockDial progress={1}>
        <DialTime
          top="Time worked today"
          value={worked}
          bottom={activeSession ? `In at ${clock(activeSession.clock_in_time)}${agency ? ` · ${agency}` : ""}` : ""}
        />
      </ClockDial>
    )
    title = now ? greeting(now, firstName) : " "
    detail = (
      <StatusLine tone="success">{notePending ? "Save your work location note before clocking out." : "You’re clocked in"}</StatusLine>
    )
    action = (
      <button type="button" className={primaryAction} onClick={handleClockOut} disabled={status === "clocking-out" || checkingIn || notePending}>
        {status === "clocking-out" ? "Clocking out…" : "Clock out"}
      </button>
    )
  } else if (status === "done" && today && activeSession) {
    const at = activeSession.clock_in_time
    const late = today.status === "late"
    dial = (
      <ClockDial progress={new Date(at).getMinutes() / 60} tone={late ? "warning" : "brand"}>
        <DialTime top="Clocked in at" value={clock(at)} bottom={[agency, late ? "late" : "on time"].filter(Boolean).join(" · ")} />
      </ClockDial>
    )
    title = "You’re clocked in"
    detail = notePending ? "Save your work location note before clocking out." : "You can close this page"
    link = true
    action = <Confirmation>Clocked in at {clock(at)}</Confirmation>
  } else if ((status === "clocked-out" || status === "finished") && today?.clock_out_time) {
    dial = (
      <ClockDial progress={1}>
        <DialTime top="Clocked out at" value={clock(today.clock_out_time)} bottom={`${duration(minutesWorked(today, new Date(today.clock_out_time)))} today`} />
      </ClockDial>
    )
    title = status === "clocked-out" ? "You’re clocked out" : "You’re done for today"
    detail = today.shift_check_ins ? "Security shift complete." : "Clock in again if you return to work."
    link = true
    action = (
      <div className="flex flex-col items-center gap-2 text-center text-[13px] leading-[18px] tracking-[0.1px] text-ink-tertiary">
        {status === "clocked-out" && <Confirmation>Clocked out at {clock(today.clock_out_time)}</Confirmation>}
        {!today.shift_check_ins && <button
          type="button"
          className="cursor-pointer rounded font-semibold text-ink-secondary underline underline-offset-2 outline-none hover:text-ink focus-visible:ring-3 focus-visible:ring-ring/40"
          onClick={() => handleClockIn(status)}
        >
          Back at work? Clock in again
        </button>}
      </div>
    )
  } else {
    // Loading, ready to clock in, or the tap is on its way.
    dial = (
      <ClockDial progress={now ? now.getMinutes() / 60 : 0} tone={lateNow ? "warning" : "brand"}>
        <DialTime
          top={t ? "Front desk code" : holiday ? "Public holiday" : fromHome ? "Home day scheduled" : offsite ? "Offsite work scheduled" : "Using your location"}
          value={now ? clock(now) : "––:––"}
          bottom={now ? format(now, "EEEE, d MMMM") : " "}
        />
      </ClockDial>
    )
    title = now ? greeting(now, firstName) : " "
    detail = !now ? " " : returning ? (
      <StatusLine tone="success">Welcome back</StatusLine>
    ) : holiday ? (
      <StatusLine tone="success">{holiday}</StatusLine>
    ) : lateNow ? (
      <StatusLine tone="warning">{spell(lateBy)} after your shift started</StatusLine>
    ) : fromHome ? (
      <StatusLine tone="success">On your home-day schedule</StatusLine>
    ) : lateBy === 0 ? (
      <StatusLine tone="success">Your shift starts at {startLabel}</StatusLine>
    ) : (
      <StatusLine tone="success">{spell(-lateBy)} before your shift</StatusLine>
    )
    action = (
      <button type="button" className={primaryAction} onClick={() => handleClockIn("ready")} disabled={status !== "ready"}>
        {status === "loading" ? "Checking…" : status === "clocking-in" ? "Clocking in…" : "Clock in"}
      </button>
    )
  }

  return (
    <div className="bg-phone-wash flex min-h-dvh flex-col overflow-x-hidden">
      <div className="mx-auto flex w-full max-w-[393px] flex-1 flex-col px-5 pt-3.5 pb-5">
        <header className="flex items-center gap-2">
          <ClockitLogo className="mr-auto" />
          <Link
            href="/my-attendance"
            className="flex h-9 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border border-line bg-white pr-3.5 pl-3 text-[13px] leading-[18px] font-semibold tracking-[0.1px] text-ink shadow-[0_4px_12px_-4px_rgba(33,75,146,0.06)] outline-none hover:border-line-strong focus-visible:ring-3 focus-visible:ring-ring/40"
          >
            <Calendar aria-hidden="true" className="size-4 text-brand" />
            <span className="max-[359px]:sr-only">My attendance</span>
          </Link>
          <AccountMenu profile={profile} />
        </header>

        <main className="relative flex flex-1 flex-col items-center">
          {fromHome && (status === "ready" || status === "clocking-in") && (
            <p className="absolute top-5 right-0 flex h-7 items-center rounded-full bg-brand-subtle px-2.5 text-xs leading-4 font-semibold tracking-[0.2px] text-brand">
              Home day
            </p>
          )}
          <div className="flex min-h-[340px] flex-1 items-center justify-center py-5">
            <div className="max-[359px]:scale-[0.88]">{dial}</div>
          </div>
          <h1 className="text-center font-heading text-2xl leading-8 font-semibold tracking-[-0.3px] text-ink">{title}</h1>
          <div className="mt-1.5 max-w-[313px] text-center text-base leading-6 text-ink-secondary">{detail}</div>
          {link && <AttendanceLink />}
          <div className={cn("w-full", link ? "mt-[22px]" : "mt-[52px]")}>{action}</div>
          {today?.shift_check_ins && <div className="mt-3 w-full"><SecurityShiftCheckIns record={today} now={now} onCheckIn={today.clock_out_time ? undefined : handleShiftCheckIn} working={checkingIn || status === "clocking-out"} /></div>}
          {today && (
            <div className="mt-3 w-full">
              <WorkLocationNote key={today.id} record={today} onSaved={(id, note) =>
                setToday(current => current?.id === id ? { ...current, work_location_note: note } : current)
              } />
            </div>
          )}
          {today?.status === "late" && (
            <div className="mt-3 w-full">
              <LateReason key={today.id} record={today} onSaved={(id, reason) =>
                setToday(current => current?.id === id ? { ...current, late_reason: reason } : current)
              } />
            </div>
          )}
        </main>
      </div>
    </div>
  )
}

function StatusLine({ tone, children }: { tone: "success" | "warning"; children: ReactNode }) {
  return (
    <span className="inline-flex items-center gap-2">
      <span aria-hidden="true" className={cn("size-1.5 shrink-0 rounded-full", tone === "success" ? "bg-[#1f8a4c]" : "bg-warning-solid")} />
      {children}
    </span>
  )
}
