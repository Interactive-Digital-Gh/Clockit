"use client"

import { useEffect, useMemo, useState } from "react"
import Link from "next/link"
import {
  addMonths,
  addWeeks,
  endOfMonth,
  endOfWeek,
  format,
  parseISO,
  startOfMonth,
  startOfWeek,
} from "date-fns"
import { ChevronDown, ChevronLeft, ChevronRight } from "lucide-react"

import { WorkLocationNote } from "@/components/work-location-note"
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/sheet"
import { api } from "@/lib/api"
import { average, clockOf, dateKey, formatClock, hoursOf, minutesOfDay } from "@/lib/attendance-insights"
import { effectiveMode } from "@/lib/report-locations"
import { cn } from "@/lib/utils"
import type { AttendanceRecord, PersonalSchedule } from "@/lib/types"

type Period = "week" | "month"

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]

const selected = "bg-[linear-gradient(140deg,#2e5aa6_4%,#1b3d77_84%)] text-white shadow-[0_4px_12px_-4px_rgba(33,75,146,0.18)]"
const roundButton =
  "flex size-11 shrink-0 cursor-pointer items-center justify-center rounded-full border border-line bg-white text-ink outline-none hover:border-line-strong focus-visible:ring-3 focus-visible:ring-ring/40 disabled:cursor-default disabled:opacity-40 disabled:hover:border-line"
const card = "rounded-3xl border border-line bg-white shadow-[0_10px_28px_-12px_rgba(33,75,146,0.06)]"

/** "8h 49m" from a number of hours. */
function span(hours: number): string {
  const minutes = Math.max(0, Math.round(hours * 60))
  return `${Math.floor(minutes / 60)}h ${String(minutes % 60).padStart(2, "0")}m`
}

function bounds(period: Period, anchor: Date): [Date, Date] {
  return period === "week"
    ? [startOfWeek(anchor, { weekStartsOn: 1 }), endOfWeek(anchor, { weekStartsOn: 1 })]
    : [startOfMonth(anchor), endOfMonth(anchor)]
}

export default function MyAttendancePage() {
  const [plan, setPlan] = useState<PersonalSchedule | null>(null)
  const [records, setRecords] = useState<AttendanceRecord[] | null>(null)
  const [period, setPeriod] = useState<Period>("month")
  // Null until someone steps away from the current week or month.
  const [picked, setPicked] = useState<Date | null>(null)
  const [now, setNow] = useState<Date | null>(null)
  const [choosing, setChoosing] = useState<{ year: number; month: number } | null>(null)

  useEffect(() => {
    let cancelled = false
    // The clock starts after mount so the server-rendered page carries no date of its own.
    const first = setTimeout(() => setNow(new Date()), 0)
    api.mySchedule().then((value) => { if (!cancelled) setPlan(value) }).catch(() => {})
    api.myAttendance(365)
      .then((history) => { if (!cancelled) setRecords(history) })
      .catch(() => { if (!cancelled) setRecords([]) })
    return () => {
      cancelled = true
      clearTimeout(first)
    }
  }, [])

  const anchor = picked ?? now
  const view = useMemo(() => {
    if (!anchor || !now) return null
    const [from, to] = bounds(period, anchor)
    const fromKey = dateKey(from)
    const toKey = dateKey(to)
    const days = (records ?? []).filter((r) => r.date >= fromKey && r.date <= toKey).sort((a, b) => b.date.localeCompare(a.date))
    const arrival = average(days.map((r) => minutesOfDay(r.clock_in_time)))
    return {
      days,
      label: period === "month" ? format(from, "MMMM yyyy") : `${format(from, "d MMM")} to ${format(to, "d MMM")}`,
      isCurrent: dateKey(now) >= fromKey && dateKey(now) <= toKey,
      onTime: days.filter((r) => r.status !== "late").length,
      arrival: arrival == null ? "—" : formatClock(Math.round(arrival)),
      hours: days.reduce((sum, r) => sum + hoursOf(r, now), 0),
    }
  }, [anchor, now, period, records])

  const step = (by: number) => {
    if (!anchor) return
    setPicked(period === "week" ? addWeeks(anchor, by) : addMonths(anchor, by))
  }
  const todayKey = now ? dateKey(now) : ""
  const isFuture = (year: number, month: number) => !!now && (year > now.getFullYear() || (year === now.getFullYear() && month > now.getMonth()))

  return (
    <div className="bg-phone-wash flex min-h-dvh flex-col overflow-x-hidden">
      <div className="mx-auto flex w-full max-w-[393px] flex-1 flex-col px-5 pt-2.5 pb-5">
        <Link href="/scan" aria-label="Back to clock in" className={cn(roundButton, "shadow-[0_4px_12px_-4px_rgba(33,75,146,0.06)]")}>
          <ChevronLeft aria-hidden="true" className="size-5" />
        </Link>
        <h1 className="mt-5 font-heading text-[28px] leading-9 font-bold tracking-[-0.4px] text-ink">My attendance</h1>

        <div role="group" aria-label="Period" className="mt-3.5 flex h-11 gap-px rounded-full bg-subtle p-1">
          {(["week", "month"] as const).map((option) => (
            <button
              key={option}
              type="button"
              aria-pressed={period === option}
              onClick={() => setPeriod(option)}
              className={cn(
                "h-9 flex-1 cursor-pointer rounded-full text-[13px] leading-[18px] font-semibold tracking-[0.1px] outline-none focus-visible:ring-3 focus-visible:ring-ring/40",
                period === option ? selected : "text-ink-secondary hover:text-ink"
              )}
            >
              {option === "week" ? "Week" : "Month"}
            </button>
          ))}
        </div>

        <div className="mt-3 flex h-11 items-center justify-between">
          <button type="button" aria-label={`Previous ${period}`} className={roundButton} onClick={() => step(-1)} disabled={!view}>
            <ChevronLeft aria-hidden="true" className="size-5" />
          </button>
          {period === "month" ? (
            <button
              type="button"
              className="flex cursor-pointer items-center gap-1.5 rounded-lg px-2 text-base leading-6 font-medium text-ink outline-none focus-visible:ring-3 focus-visible:ring-ring/40"
              onClick={() => anchor && setChoosing({ year: anchor.getFullYear(), month: anchor.getMonth() })}
            >
              {view?.label ?? " "}
              <ChevronDown aria-hidden="true" className="size-4 text-ink-secondary" />
            </button>
          ) : (
            <p className="text-base leading-6 font-medium text-ink">{view?.label ?? " "}</p>
          )}
          <button type="button" aria-label={`Next ${period}`} className={roundButton} onClick={() => step(1)} disabled={!view || view.isCurrent}>
            <ChevronRight aria-hidden="true" className="size-5" />
          </button>
        </div>

        <dl className={cn(card, "mt-3 grid h-[92px] grid-cols-3 py-[15px]")}>
          {[
            ["On time", view && records ? `${view.onTime} of ${view.days.length}` : "—"],
            ["Average in", view && records ? view.arrival : "—"],
            ["Hours", view && records ? `${Math.round(view.hours)}h` : "—"],
          ].map(([label, value], index) => (
            <div key={label} className={cn("px-[15px]", index > 0 && "border-l border-line")}>
              <dt className="text-[13px] leading-[18px] tracking-[0.1px] text-ink-secondary">{label}</dt>
              <dd className="mt-2 text-[28px] leading-none font-light tracking-[-0.84px] whitespace-nowrap text-ink">{value}</dd>
            </div>
          ))}
        </dl>

        <div className={cn(card, "mt-4 px-[15px]")}>
          {!records || !view ? (
            <p className="py-8 text-center text-sm text-ink-tertiary">Loading your attendance…</p>
          ) : view.days.length === 0 ? (
            <p className="py-8 text-center text-sm text-ink-tertiary">
              No clock-ins {view.isCurrent ? `this ${period} yet` : `in this ${period}`}.
            </p>
          ) : (
            <ul className="divide-y divide-line">
              {view.days.map((record) => {
                const day = parseISO(record.date)
                const late = record.status === "late"
                const home = !record.location_verified && effectiveMode(plan, record.date) === "remote"
                const detail = record.clock_out_time
                  ? `Out ${clockOf(record.clock_out_time)} · ${home ? "from home" : span(hoursOf(record))}`
                  : [record.date === todayKey ? "Today" : "No clock-out", home ? "from home" : record.employee?.agency?.name].filter(Boolean).join(" · ")
                return (
                  <li key={record.id} className="flex items-center gap-3.5 py-[9px]">
                    <div className="flex h-[52px] w-12 shrink-0 flex-col items-center rounded-[14px] bg-canvas pt-[7px]">
                      <span className="text-xs leading-4 tracking-[0.2px] text-ink-tertiary">{format(day, "EEE")}</span>
                      <span className="font-heading text-lg leading-[26px] font-semibold text-ink">{format(day, "d")}</span>
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="text-sm leading-5 font-medium text-ink">In {clockOf(record.clock_in_time)}</p>
                      <p className="mt-0.5 truncate text-[13px] leading-[18px] tracking-[0.1px] text-ink-tertiary">{detail}</p>
                      {record.late_reason && <p className="mt-1 text-sm whitespace-pre-wrap wrap-anywhere text-ink-secondary">Late reason: {record.late_reason}</p>}
                      {record.work_location_note && <p className="mt-1 text-sm whitespace-pre-wrap wrap-anywhere text-ink-secondary">Work location note · {record.work_location_note}</p>}
                      {record.work_location_note_required && !record.work_location_note && (
                        <div className="mt-2">
                          <WorkLocationNote record={record} onSaved={(id, note) => setRecords(current =>
                            current?.map(entry => entry.id === id ? { ...entry, work_location_note: note } : entry) ?? null
                          )} />
                        </div>
                      )}
                    </div>
                    <span
                      className={cn(
                        "flex h-7 shrink-0 items-center rounded-full px-2.5 text-xs leading-4 font-semibold tracking-[0.2px]",
                        late ? "bg-warning-bg text-warning-text" : "bg-success-bg text-success-text"
                      )}
                    >
                      {late ? "Late" : "On time"}
                    </span>
                  </li>
                )
              })}
            </ul>
          )}
        </div>
      </div>

      <Sheet open={choosing != null} onOpenChange={(open) => { if (!open) setChoosing(null) }}>
        <SheetContent
          side="bottom"
          showCloseButton={false}
          className="mx-auto max-w-[393px] gap-0 rounded-t-[28px] border-0 bg-white px-5 pt-2.5 pb-4 shadow-[0_-8px_32px_rgba(33,75,146,0.15)]"
        >
          {choosing && (
            <>
              <span aria-hidden="true" className="mx-auto h-1 w-10 rounded-sm bg-line-strong" />
              <SheetTitle className="mt-[18px] font-heading text-xl leading-7 font-semibold tracking-[-0.2px] text-ink">Choose a month</SheetTitle>
              <SheetDescription className="sr-only">Pick the month of attendance to show.</SheetDescription>
              <div className="mt-4 flex h-11 items-center justify-between rounded-full bg-canvas px-1">
                <button
                  type="button"
                  aria-label="Previous year"
                  className="flex size-9 cursor-pointer items-center justify-center rounded-full text-ink outline-none focus-visible:ring-3 focus-visible:ring-ring/40"
                  onClick={() => setChoosing({ ...choosing, year: choosing.year - 1 })}
                >
                  <ChevronLeft aria-hidden="true" className="size-5" />
                </button>
                <p aria-live="polite" className="text-base leading-6 font-medium text-ink">{choosing.year}</p>
                <button
                  type="button"
                  aria-label="Next year"
                  className="flex size-9 cursor-pointer items-center justify-center rounded-full text-ink outline-none focus-visible:ring-3 focus-visible:ring-ring/40 disabled:cursor-default disabled:opacity-35"
                  disabled={!now || choosing.year >= now.getFullYear()}
                  onClick={() => setChoosing({ ...choosing, year: choosing.year + 1 })}
                >
                  <ChevronRight aria-hidden="true" className="size-5" />
                </button>
              </div>
              <div className="mt-4 grid grid-cols-3 gap-2">
                {MONTHS.map((name, month) => (
                  <button
                    key={name}
                    type="button"
                    aria-pressed={choosing.month === month}
                    disabled={isFuture(choosing.year, month)}
                    onClick={() => setChoosing({ ...choosing, month })}
                    className={cn(
                      "h-[46px] cursor-pointer rounded-full text-[13px] leading-[18px] font-semibold tracking-[0.1px] outline-none focus-visible:ring-3 focus-visible:ring-ring/40 disabled:cursor-default disabled:opacity-35",
                      choosing.month === month ? selected : "border border-line bg-white text-ink hover:border-line-strong"
                    )}
                  >
                    {name}
                  </button>
                ))}
              </div>
              <button
                type="button"
                disabled={isFuture(choosing.year, choosing.month)}
                onClick={() => {
                  setPicked(new Date(choosing.year, choosing.month, 1))
                  setChoosing(null)
                }}
                className="mt-3.5 flex h-14 w-full cursor-pointer items-center justify-center rounded-full bg-brand text-sm leading-5 font-semibold tracking-[0.1px] text-white shadow-[0_12px_28px_-10px_rgba(33,75,146,0.3),inset_0_1px_0_rgba(255,255,255,0.22)] outline-none hover:bg-brand-700 focus-visible:ring-3 focus-visible:ring-ring/40 disabled:cursor-default disabled:opacity-60"
              >
                Show {format(new Date(choosing.year, choosing.month, 1), "MMMM")}
              </button>
            </>
          )}
        </SheetContent>
      </Sheet>
    </div>
  )
}
