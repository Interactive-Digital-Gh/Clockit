"use client"

import { useMemo, useState } from "react"
import {
  addDays,
  addMonths,
  endOfMonth,
  format,
  getDay,
  isSameMonth,
  parseISO,
  startOfMonth,
  startOfWeek,
  subMonths,
} from "date-fns"
import { Calendar, Check, Clock, Loader2, LogIn, LogOut, Timer, type LucideIcon } from "lucide-react"

import { ReportIssueDialog } from "@/components/report-issue-dialog"
import { LateReason } from "@/components/late-reason"
import { TemporaryPasswordDialog } from "@/components/temporary-password-dialog"
import { SecurityShiftCheckIns } from "@/components/security-shift-check-ins"
import { WorkLocationNote } from "@/components/work-location-note"
import { recordedLocation } from "@/lib/report-locations"
import { PageHeader } from "@/components/ui/page-header"
import { FilterChip, PeriodStepper, SectionCard, SectionHeader, TonePill } from "@/components/ui/section-card"
import { average, clockOf, dateKey, formatClock, hoursOf, minutesOfDay } from "@/lib/attendance-insights"
import { cn } from "@/lib/utils"
import { useMyAttendance } from "@/hooks/use-my-attendance"
import { useProfile } from "@/hooks/use-profile"
import type { AttendanceRecord } from "@/lib/types"

const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"]

const headerButton =
  "flex h-11 cursor-pointer items-center gap-2 rounded-full border border-line bg-white px-[18px] text-[13px] leading-[18px] font-semibold tracking-[0.1px] text-ink shadow-control transition-colors outline-none hover:border-line-strong focus-visible:ring-3 focus-visible:ring-ring/40 disabled:cursor-default disabled:opacity-70 [&>svg]:size-[18px]"

/** "8h 49m" from a number of hours. */
function span(hours: number): string {
  const minutes = Math.max(0, Math.round(hours * 60))
  return `${Math.floor(minutes / 60)}h ${String(minutes % 60).padStart(2, "0")}m`
}

function inMonth(records: AttendanceRecord[], month: Date): AttendanceRecord[] {
  const from = dateKey(startOfMonth(month))
  const to = dateKey(endOfMonth(month))
  return records.filter((record) => record.date >= from && record.date <= to)
}

function arrivalOf(records: AttendanceRecord[]): number | null {
  return average(records.map((record) => minutesOfDay(record.clock_in_time)))
}

function Stat({ icon, title, value, note }: { icon: LucideIcon; title: string; value: string; note: string }) {
  return (
    <SectionCard className="p-6">
      <SectionHeader icon={icon} title={title} />
      <p className="mt-6 text-[44px] leading-none font-light tracking-[-1.3px] whitespace-nowrap text-ink">{value}</p>
      <p className="mt-3.5 text-[13px] leading-[18px] tracking-[0.1px] text-ink-secondary">{note}</p>
    </SectionCard>
  )
}

export default function MyAttendancePage() {
  const { profile } = useProfile()
  const { records, today, isLoading, working, now, clockIn, clockOut, shiftCheckIn, applyLateReason, applyWorkLocationNote } = useMyAttendance(365)
  // Null until someone steps away from the current month.
  const [picked, setPicked] = useState<Date | null>(null)
  const [lateOnly, setLateOnly] = useState(false)

  const month = picked ?? now
  const view = useMemo(() => {
    if (!month || !now) return null
    // Today's record is the fresher copy of that day, so it replaces the one in the history.
    const all = today ? [today, ...records.filter((record) => record.date !== today.date)] : records
    const days = inMonth(all, month)
    const arrival = arrivalOf(days)
    const before = arrivalOf(inMonth(all, subMonths(month, 1)))
    const shift = arrival != null && before != null ? Math.round(arrival - before) : null
    const earlier = format(subMonths(month, 1), "MMMM")
    const first = startOfWeek(startOfMonth(month), { weekStartsOn: 1 })
    const weeks = Math.ceil((((getDay(startOfMonth(month)) + 6) % 7) + endOfMonth(month).getDate()) / 7)
    return {
      days: [...days].sort((a, b) => b.date.localeCompare(a.date)),
      byDate: new Map(days.map((record) => [record.date, record])),
      cells: Array.from({ length: weeks * 7 }, (_, index) => addDays(first, index)),
      isCurrent: isSameMonth(month, now),
      isPrevious: isSameMonth(month, subMonths(now, 1)),
      onTime: days.filter((record) => record.status !== "late").length,
      arrival: arrival == null ? "—" : formatClock(Math.round(arrival)),
      arrivalNote: shift == null ? "No clock-ins to compare with"
        : shift === 0 ? `Same as ${earlier}`
          : `${Math.abs(shift)} min ${shift > 0 ? "later" : "earlier"} than ${earlier}`,
      hours: days.reduce((sum, record) => sum + hoursOf(record, now), 0),
    }
  }, [month, now, records, today])

  const period = !view ? " " : view.isCurrent ? "This month" : format(month!, "MMMM yyyy")
  const todayKey = now ? dateKey(now) : ""
  const rows = view ? view.days.filter((record) => !lateOnly || record.status === "late") : []
  const isIn = !!today && !today.clock_out_time
  const notePending = today?.work_location_note_required && !today.work_location_note
  const firstName = profile?.full_name?.trim().split(/\s+/)[0]

  return (
    <>
      <PageHeader
        title="My attendance"
        description={`Your own clock-ins${firstName ? `, ${firstName}` : ""}. Everyone in Clockit sees this page.`}
      >
        {profile?.is_temporary_staff && <TemporaryPasswordDialog />}
        {profile && !(today?.shift_check_ins && today.clock_out_time) && (
          <button
            type="button"
            className={headerButton}
            disabled={isLoading || !now || working || (isIn && notePending)}
            onClick={isIn ? clockOut : clockIn}
          >
            {working ? <Loader2 aria-hidden="true" className="animate-spin" /> : isIn ? <LogOut aria-hidden="true" /> : <LogIn aria-hidden="true" />}
            {isIn ? "Clock out" : today ? "Clock in again" : "Clock in"}
          </button>
        )}
        {profile && (
          <ReportIssueDialog
            source="Dashboard"
            initialCategory="time_correction"
            trigger={
              <button type="button" className={headerButton}>
                <Clock aria-hidden="true" />
                Request a time fix
              </button>
            }
          />
        )}
      </PageHeader>
      {today?.shift_check_ins && <div className="max-w-xl"><SecurityShiftCheckIns record={today} now={now} onCheckIn={isIn ? shiftCheckIn : undefined} working={working} /></div>}
      {today && (
        <SectionCard key={today.id} className="max-w-xl px-5 py-3">
          <WorkLocationNote record={today} onSaved={applyWorkLocationNote} />
          {today.status === "late" && <LateReason record={today} onSaved={applyLateReason} />}
        </SectionCard>
      )}

      <div className="grid gap-4 md:grid-cols-3">
        <Stat icon={Check} title="On time" value={view && !isLoading ? `${view.onTime} of ${view.days.length}` : "—"} note={period} />
        <Stat icon={Clock} title="Average arrival" value={view && !isLoading ? view.arrival : "—"} note={view && !isLoading ? view.arrivalNote : " "} />
        <Stat icon={Timer} title="Hours worked" value={view && !isLoading ? `${Math.round(view.hours)}h` : "—"} note={period} />
      </div>

      <div className="grid gap-4 xl:grid-cols-[minmax(0,668fr)_minmax(0,688fr)]">
        <SectionCard className="flex flex-col p-6">
          <SectionHeader icon={Calendar} title={month ? format(month, "MMMM yyyy") : " "}>
            <PeriodStepper
              label={month ? format(month, "MMMM") : ""}
              onPrevious={() => month && setPicked(subMonths(month, 1))}
              onNext={() => month && setPicked(addMonths(month, 1))}
              nextDisabled={!view || view.isCurrent}
              className="w-[196px]"
            />
          </SectionHeader>
          <div className="mt-6 grid grid-cols-7 gap-1.5 text-center text-[13px] leading-[18px] tracking-[0.1px] text-ink-secondary" aria-hidden="true">
            {WEEKDAYS.map((day) => <span key={day}>{day}</span>)}
          </div>
          <ol className="mt-2.5 grid grid-cols-7 gap-1.5">
            {view?.cells.map((day) => {
              const key = dateKey(day)
              if (!isSameMonth(day, month!)) return <li key={key} aria-hidden="true" />
              const record = view.byDate.get(key)
              const isToday = key === todayKey
              const weekend = getDay(day) === 0 || getDay(day) === 6
              return (
                <li
                  key={key}
                  aria-current={isToday ? "date" : undefined}
                  className={cn(
                    "flex h-[88px] flex-col justify-between rounded-xl border p-1.5 sm:p-2",
                    isToday ? "border-[1.5px] border-brand bg-white" : weekend ? "border-line bg-canvas" : "border-line bg-white"
                  )}
                >
                  <span className="flex items-center justify-between gap-1 px-0.5 text-sm leading-5 text-ink">
                    <span className={cn(isToday ? "font-semibold" : "font-medium", weekend && !isToday && "text-ink-secondary")}>
                      <span className="sr-only">{format(day, "EEEE")} </span>
                      {format(day, "d")}
                    </span>
                    {isToday && <span className="text-xs leading-4 font-medium text-brand max-sm:sr-only">Today</span>}
                  </span>
                  {record && (
                    <TonePill
                      tone={record.status === "late" ? "warning" : "success"}
                      className="justify-center px-0 py-[5px] max-sm:text-[10px] max-sm:tracking-normal"
                    >
                      <span className="sr-only">{record.status === "late" ? "Late, in at " : "On time, in at "}</span>
                      {clockOf(record.clock_in_time)}
                    </TonePill>
                  )}
                </li>
              )
            })}
          </ol>
          <div className="mt-auto flex gap-2 pt-6" aria-hidden="true">
            <TonePill tone="success" className="px-2.5 py-1.5">On time</TonePill>
            <TonePill tone="warning" className="px-2.5 py-1.5">Late</TonePill>
          </div>
        </SectionCard>

        <SectionCard className="pt-6">
          <div className="px-6">
            <SectionHeader icon={Clock} title="Day by day" />
            <div className="mt-4 flex flex-wrap gap-2">
              <FilterChip active={!!view?.isCurrent} onClick={() => setPicked(null)}>This month</FilterChip>
              <FilterChip active={!!view?.isPrevious} onClick={() => now && setPicked(subMonths(now, 1))}>Last month</FilterChip>
              <FilterChip active={lateOnly} onClick={() => setLateOnly((on) => !on)}>Late only</FilterChip>
            </div>
          </div>
          <div className="mt-[18px] overflow-x-auto border-t border-line">
            <table className="w-full min-w-[560px] text-left text-sm leading-5 text-ink">
              <thead>
                <tr className="border-b border-line text-ink-secondary [&>th]:py-3 [&>th]:font-normal">
                  <th scope="col" className="pl-6">Day</th>
                  <th scope="col" className="w-[15%]">In</th>
                  <th scope="col" className="w-[15%]">Out</th>
                  <th scope="col" className="w-[17%]">Hours</th>
                  <th scope="col" className="w-[19%] pr-6">Status</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((record) => {
                  const place = recordedLocation(record)
                  const agency = record.employee?.agency?.name
                  const where = place === "On-site" && agency ? `At ${agency}` : place
                  return (
                    <tr key={record.id} className="border-b border-line last:border-b-0 [&>td]:py-[13px]">
                      <td className="pl-6">
                        <p className="text-base leading-6 font-medium">{format(parseISO(record.date), "EEE d MMM")}</p>
                        <p className="text-[13px] leading-[18px] tracking-[0.1px] text-ink-tertiary">
                          {where}{record.date === todayKey && " · today"}
                        </p>
                        {record.late_reason && <p className="mt-1 text-sm whitespace-pre-wrap wrap-anywhere text-ink-secondary">Late reason: {record.late_reason}</p>}
                        {record.work_location_note && <p className="mt-1 text-sm whitespace-pre-wrap wrap-anywhere text-ink-secondary">Work location note · {record.work_location_note}</p>}
                        {record.date !== todayKey && record.work_location_note_required && !record.work_location_note && (
                          <div className="mt-2 max-w-xs"><WorkLocationNote record={record} onSaved={applyWorkLocationNote} /></div>
                        )}
                      </td>
                      <td>{clockOf(record.clock_in_time)}</td>
                      <td>{clockOf(record.clock_out_time)}</td>
                      <td>{record.clock_out_time ? span(hoursOf(record)) : "—"}</td>
                      <td className="pr-6">
                        <TonePill tone={record.status === "late" ? "warning" : "success"} className="px-2.5 py-1.5">
                          {record.status === "late" ? "Late" : "On time"}
                        </TonePill>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
            {rows.length === 0 && (
              <p className="px-6 py-10 text-center text-sm text-ink-tertiary">
                {isLoading || !view ? "Loading your attendance…"
                  : lateOnly && view.days.length ? "No late days in this month."
                    : view.isCurrent ? "No clock-ins this month yet." : "No clock-ins in this month."}
              </p>
            )}
          </div>
        </SectionCard>
      </div>
    </>
  )
}
