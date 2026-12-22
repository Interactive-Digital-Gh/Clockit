"use client"

import type { ReactNode } from "react"
import { addDays, format, parseISO } from "date-fns"
import { CalendarDays, Clock, Loader2, LogOut } from "lucide-react"

import { ClockDial } from "@/components/clock-dial"
import { PageHeader } from "@/components/ui/page-header"
import { SectionCard, SectionHeader, TonePill, type Tone } from "@/components/ui/section-card"
import { clockOf, dateKey, hoursOf, workWeek } from "@/lib/attendance-insights"
import { effectiveMode, plannedShift, recordedLocation } from "@/lib/report-locations"
import { cn } from "@/lib/utils"
import { useMyAttendance } from "@/hooks/use-my-attendance"
import { LateReason } from "@/components/late-reason"
import { WorkLocationNote } from "@/components/work-location-note"
import { SecurityShiftCheckIns } from "@/components/security-shift-check-ins"
import { useProfile } from "@/hooks/use-profile"
import type { WorkMode } from "@/lib/types"

const MODE: Record<WorkMode, { label: string; tone: Tone }> = {
  remote: { label: "Home", tone: "info" },
  office: { label: "Office", tone: "neutral" },
  off_site: { label: "Offsite work", tone: "info" },
  off: { label: "Off", tone: "neutral" },
}

const actionButton =
  "flex h-14 w-full cursor-pointer items-center justify-center gap-2.5 rounded-full text-sm leading-5 font-semibold tracking-[0.1px] transition-colors outline-none focus-visible:ring-3 focus-visible:ring-ring/40 disabled:cursor-default disabled:opacity-70 [&>svg]:size-5"
const primaryAction = cn(actionButton, "bg-brand text-white shadow-[0_12px_28px_-10px_rgba(33,75,146,0.3),inset_0_1px_0_rgba(255,255,255,0.22)] hover:bg-brand-700")
const quietAction = cn(actionButton, "border border-line-strong bg-white text-ink hover:bg-canvas")

/** "2h 14m", or "14m" inside the first hour. */
function span(hours: number): string {
  const minutes = Math.max(0, Math.round(hours * 60))
  return minutes < 60 ? `${minutes}m` : `${Math.floor(minutes / 60)}h ${String(minutes % 60).padStart(2, "0")}m`
}

/** "Mon and Wed", "Mon, Wed and Fri". */
function listOf(items: string[]): string {
  return items.length < 2 ? items.join("") : `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`
}

function greeting(now: Date, name: string): string {
  const hour = now.getHours()
  const hello = hour < 12 ? "Good morning" : hour < 17 ? "Good afternoon" : "Good evening"
  return name ? `${hello}, ${name}` : hello
}

/** Today for staff: clock in or out, see the plan, and add context to attendance. */
export function StaffTodayView() {
  const { profile } = useProfile()
  const { records, today, isLoading, working, now, clockIn, clockOut, shiftCheckIn, applyLateReason, applyWorkLocationNote, plan, modeToday: mode, agency } = useMyAttendance(30)

  const firstName = profile?.full_name?.trim().split(/\s+/)[0] ?? ""
  const todayKey = now ? dateKey(now) : ""
  const holiday = mode === "off" && plan?.public_holidays?.[todayKey]
  const isIn = !!today && !today.clock_out_time
  const isOut = !!today?.clock_out_time
  const late = today?.status === "late"
  const notePending = today?.work_location_note_required && !today.work_location_note

  const dayLine = !now
    ? " "
    : `${format(now, "EEEE d MMMM")}. ${
        mode === "remote" ? "You’re scheduled to work from home today."
          : mode === "office" ? `Office day${agency ? ` at ${agency}` : ""}.`
            : mode === "off_site" ? "You’re scheduled to work offsite today."
            : holiday ? `${holiday}, a public holiday.`
              : mode === "off" ? "You’re not scheduled to work today."
              : "No work schedule is set for you yet."
      }`

  let pill: ReactNode
  let title: string
  let text: string
  let action: ReactNode = null
  let dialBottom: string

  if (isLoading || !now) {
    pill = <TonePill tone="neutral" className="px-[30px] py-1.5">Checking</TonePill>
    title = "One moment"
    text = "Loading today’s status."
    dialBottom = now ? format(now, "EEEE d MMM") : " "
  } else if (isIn && today) {
    const session = today.sessions?.find((visit) => !visit.clock_out_time) ?? today
    pill = <TonePill tone={late ? "warning" : "success"} className="px-[22px] py-1.5">Clocked in · {late ? "late" : "on time"}</TonePill>
    title = "You’re clocked in"
    text = `Started at ${clockOf(session.clock_in_time)}${session.location_verified && agency ? ` at ${agency}` : ""}. ${notePending ? "Save your work location note before clocking out." : "Clock out when you finish for the day."}`
    action = (
      <button type="button" className={quietAction} onClick={clockOut} disabled={working || notePending}>
        {working ? <Loader2 aria-hidden="true" className="animate-spin" /> : <LogOut aria-hidden="true" />}
        Clock out
      </button>
    )
    dialBottom = `Working ${span(hoursOf(today, now))}`
  } else {
    const again = isOut && today
    if (again) {
      pill = <TonePill tone="neutral" className="px-[30px] py-1.5">Clocked out</TonePill>
      title = "You’re done for today"
      text = `In at ${clockOf(today.clock_in_time)}, out at ${clockOf(today.clock_out_time)}. ${span(hoursOf(today, now))} today.`
    } else if (mode === "office") {
      pill = <TonePill tone="neutral" className="px-[30px] py-1.5">Office day</TonePill>
      title = "Ready to start?"
      text = "At the office, scan the reception code. If you’re working elsewhere, clock in here."
    } else if (mode === "off_site") {
      pill = <TonePill tone="info" className="px-[30px] py-1.5">Offsite work</TonePill>
      title = "Ready to start?"
      text = "Clock in here when you start your offsite assignment."
    } else if (mode === "remote") {
      pill = <TonePill tone="info" className="bg-brand-subtle px-[30px] py-1.5 text-brand">Home day</TonePill>
      title = "Ready to start?"
      text = "Clock in when you start work."
    } else {
      pill = <TonePill tone="neutral" className="px-[30px] py-1.5">{holiday ? "Public holiday" : mode === "off" ? "Day off" : "No schedule"}</TonePill>
      title = "Ready to start?"
      text = "Scan the Clockit code at the front desk with your phone, or clock in from here."
    }
    action = again && today.shift_check_ins ? null : (
      <button type="button" className={again ? quietAction : primaryAction} onClick={clockIn} disabled={working}>
        {working ? <Loader2 aria-hidden="true" className="animate-spin" /> : <Clock aria-hidden="true" />}
        {again ? "Clock in again" : "Clock in"}
      </button>
    )
    dialBottom = format(now, "EEEE d MMM")
  }

  const week = now ? workWeek(now) : []
  if (week.length) {
    const weekend = [addDays(week[0], 5), addDays(week[0], 6)]
    if (weekend.some(day => plannedShift(plan, dateKey(day)))) week.push(...weekend)
  }
  const byDate = new Map(records.map((record) => [record.date, record]))
  if (today) byDate.set(today.date, today)
  const homeDays = week.filter((day) => effectiveMode(plan, dateKey(day)) === "remote").map((day) => format(day, "EEE"))
  const recent = todayKey ? records.filter((record) => record.date < todayKey).slice(0, 5) : []

  return (
    <>
      <PageHeader title={now ? greeting(now, firstName) : " "} description={dayLine} />

      <div className="grid gap-4 xl:grid-cols-[minmax(0,880fr)_minmax(0,476fr)]">
        <SectionCard className="flex flex-col items-center justify-center gap-x-[60px] gap-y-8 px-6 py-10 md:flex-row md:px-10 xl:min-h-[520px]">
          <ClockDial
            progress={now ? now.getMinutes() / 60 : 0}
            className="size-[300px] sm:size-[380px]"
          >
            <p className="mt-[102px] text-[72px] leading-[92px] font-extralight tracking-[-2.2px] whitespace-nowrap text-ink sm:mt-[132px] sm:text-[92px] sm:tracking-[-2.76px]">
              {now ? format(now, "HH:mm") : "––:––"}
            </p>
            <p className="mt-1 text-sm leading-5 text-ink-secondary">{dialBottom}</p>
          </ClockDial>
          <div className="w-full max-w-[340px]">
            {pill}
            <h2 className="mt-4 font-heading text-[28px] leading-9 font-bold tracking-[-0.4px] text-ink">{title}</h2>
            <p className="mt-4 min-h-12 text-base leading-6 text-ink-secondary">{text}</p>
            {action && <div className="mt-9">{action}</div>}
            {today?.shift_check_ins && <div className="mt-3"><SecurityShiftCheckIns record={today} now={now} onCheckIn={isIn ? shiftCheckIn : undefined} working={working} /></div>}
            {today && (
              <div className="mt-3"><WorkLocationNote key={today.id} record={today} onSaved={applyWorkLocationNote} /></div>
            )}
            {today?.status === "late" && (
              <div className="mt-3"><LateReason key={today.id} record={today} onSaved={applyLateReason} /></div>
            )}
          </div>
        </SectionCard>

        <SectionCard className="flex flex-col p-6">
          <SectionHeader icon={CalendarDays} title="This week" />
          <ul className="mt-[26px] -mx-3 flex flex-col gap-2.5">
            {week.map((day) => {
              const key = dateKey(day)
              const planned = effectiveMode(plan, key)
              const hours = plannedShift(plan, key)
              const holidayName = planned === "off" && plan?.public_holidays?.[key]
              const record = byDate.get(key)
              const isToday = key === todayKey
              return (
                <li
                  key={key}
                  className={cn("flex h-[52px] items-center rounded-2xl px-5", isToday && "bg-brand-subtle")}
                  aria-current={isToday ? "date" : undefined}
                >
                  <span className="w-[108px] shrink-0 text-base leading-6 font-medium text-ink">{format(day, "EEE d")}</span>
                  {planned && (
                    <TonePill
                      tone={MODE[planned].tone}
                      className={cn("min-w-20 justify-center py-1.5", planned === "remote" && "bg-brand-subtle text-brand", isToday && "bg-transparent")}
                      title={holidayName || undefined}
                    >
                      {holidayName ? "Holiday" : MODE[planned].label}
                    </TonePill>
                  )}
                  <span className="ml-auto text-right text-sm leading-5 text-ink-secondary">
                    {hours ? `${hours.start}–${hours.end}${hours.end < hours.start ? " (+1 day)" : ""}` : record ? clockOf(record.clock_in_time) : isToday ? "Not yet" : "—"}
                  </span>
                </li>
              )
            })}
          </ul>
          <p className="mt-auto px-2 pt-6 text-[13px] leading-[18px] tracking-[0.1px] text-ink-tertiary">
            {!week.some((day) => effectiveMode(plan, dateKey(day))) ? "No work schedule is set for you yet." : homeDays.length ? `Home days: ${listOf(homeDays)}` : "No home days this week."}
          </p>
        </SectionCard>
      </div>

      <SectionCard className="p-6">
        <SectionHeader icon={Clock} title="Recent days" />
        {isLoading ? (
          <p className="px-2 py-8 text-sm text-ink-tertiary">Loading your recent days…</p>
        ) : recent.length === 0 ? (
          <p className="px-2 py-8 text-sm text-ink-tertiary">No earlier clock-ins on record yet.</p>
        ) : (
          <ul className="mt-5 divide-y divide-line px-2">
            {recent.map((record) => (
              <li key={record.id} className="flex items-center justify-between gap-4 py-3">
                <div className="min-w-0">
                  <p className="text-base leading-6 font-medium text-ink">{format(parseISO(record.date), "EEE d MMM")}</p>
                  <p className="text-[13px] leading-[18px] tracking-[0.1px] text-ink-tertiary">
                    {recordedLocation(record)} · {clockOf(record.clock_in_time)}
                    {record.clock_out_time ? ` to ${clockOf(record.clock_out_time)}` : ", no clock-out"}
                  </p>
                </div>
                <TonePill tone={record.status === "late" ? "warning" : "success"} className="w-28 justify-center py-1.5">
                  {record.status === "late" ? "Late" : "On time"}
                </TonePill>
              </li>
            ))}
          </ul>
        )}
      </SectionCard>
    </>
  )
}
