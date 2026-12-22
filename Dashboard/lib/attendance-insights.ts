// Shared maths for the Today, Attendance and Reports screens. Everything here
// is derived on the client from /attendance and /employees — no extra endpoints.

import { addDays, format, isSameMonth, isWeekend, parseISO, startOfWeek, subDays } from "date-fns"

import { effectiveMode, isWithinPlacement } from "@/lib/report-locations"
import type { AttendanceRecord, AttendanceSession, Employee, PublicHolidays } from "@/lib/types"

/** Mirrors Backend settings.shift_start_hour / shift_start_minute (08:30). */
export const SHIFT_START_MINUTES = 8 * 60 + 30
export const SHIFT_START_LABEL = "08:30"

/** Arrival bands — same cut-offs as Backend/app/services/report_email.py. */
export const ARRIVAL_BANDS = [
  { key: "early", label: "Early", range: "On time", color: "var(--hr-bg-brand)", tone: "success" },
  { key: "l1", label: "L1", range: "Up to 30 min after start", color: "var(--brand-300)", tone: "info" },
  { key: "l2", label: "L2", range: "31–90 min after start", color: "var(--chart-5)", tone: "warning" },
  { key: "l3", label: "L3", range: "Over 90 min after start", color: "var(--accent-alert)", tone: "danger" },
] as const

export type BandCounts = [number, number, number, number]

export function dateKey(date: Date): string {
  return format(date, "yyyy-MM-dd")
}

/** Minutes past midnight on the timestamp's wall clock, as the UI displays it. */
export function minutesOfDay(iso: string): number {
  const d = parseISO(iso)
  return d.getHours() * 60 + d.getMinutes()
}

export function formatClock(minutes: number | null | undefined): string {
  if (minutes == null || Number.isNaN(minutes)) return "—"
  const rounded = Math.round(minutes)
  return `${String(Math.floor(rounded / 60)).padStart(2, "0")}:${String(rounded % 60).padStart(2, "0")}`
}

export function clockOf(iso: string | null | undefined): string {
  return iso ? formatClock(minutesOfDay(iso)) : "—"
}

export function average(values: number[]): number | null {
  return values.length ? values.reduce((sum, v) => sum + v, 0) / values.length : null
}

export function bandOf(record: AttendanceRecord): 0 | 1 | 2 | 3 {
  if (record.scheduled_start_at) {
    if (record.status !== "late") return 0
    const delay = Math.floor((Date.parse(record.clock_in_time) - Date.parse(record.scheduled_start_at)) / 60_000)
    return delay <= 30 ? 1 : delay <= 90 ? 2 : 3
  }
  const minutes = minutesOfDay(record.clock_in_time)
  if (minutes <= SHIFT_START_MINUTES) return 0
  if (minutes <= 9 * 60) return 1
  if (minutes <= 10 * 60) return 2
  return 3
}

export function bandCounts(records: AttendanceRecord[]): BandCounts {
  const counts: BandCounts = [0, 0, 0, 0]
  for (const record of records) counts[bandOf(record)] += 1
  return counts
}

/** Monday to Friday of the week containing `anchor`. */
export function workWeek(anchor: Date): Date[] {
  const monday = startOfWeek(anchor, { weekStartsOn: 1 })
  return Array.from({ length: 5 }, (_, i) => addDays(monday, i))
}

export function previousWorkday(date: Date, holidays?: PublicHolidays): Date {
  let d = subDays(date, 1)
  while (isWeekend(d) || holidays?.[dateKey(d)]) d = subDays(d, 1)
  return d
}

export function activeRoster(employees: Employee[]): Employee[] {
  return employees.filter((e) => e.is_active !== false).sort((a, b) => a.name.localeCompare(b.name))
}

export function recordsByEmployee(records: AttendanceRecord[]): Map<string, Map<string, AttendanceRecord>> {
  const map = new Map<string, Map<string, AttendanceRecord>>()
  for (const record of records) {
    let days = map.get(record.employee_id)
    if (!days) map.set(record.employee_id, (days = new Map()))
    days.set(record.date, record)
  }
  return map
}

/** Was this person expected in on `date`? Off-duty schedule days don't count as absences. */
export function isExpected(employee: Pick<Employee, "work_schedule" | "assignments" | "date_join" | "temporary_access_ends_on" | "ritevizor_linked">, date: string, holidays?: PublicHolidays): boolean {
  return isWithinPlacement(employee, date) && effectiveMode(employee, date, holidays) !== "off"
}

/** Consecutive working days, ending today, that the person clocked in late. */
export function lateStreak(days: Map<string, AttendanceRecord> | undefined, today: Date, holidays?: PublicHolidays): number {
  if (!days) return 0
  let streak = 0
  let cursor = today
  // The fetch window bounds this; ten working days is plenty for a "running" note.
  for (let i = 0; i < 10; i++) {
    if (days.get(dateKey(cursor))?.status !== "late") break
    streak += 1
    cursor = previousWorkday(cursor, holidays)
  }
  return streak
}

const COUNT_WORDS = ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten"]
export function countWord(n: number): string {
  return COUNT_WORDS[n] ?? String(n)
}

export function sessionsOf(record: AttendanceRecord): Pick<AttendanceSession, "clock_in_time" | "clock_out_time">[] {
  const sessions = record.sessions?.length
    ? record.sessions
    : [{ clock_in_time: record.clock_in_time, clock_out_time: record.clock_out_time }]
  return [...sessions].sort((a, b) => a.clock_in_time.localeCompare(b.clock_in_time))
}

/** "34h" — whole hours, the way the week grid shows them. */
export function wholeHours(hours: number): string {
  return hours > 0 ? `${Math.round(hours)}h` : "—"
}

/** Hours so far for a record, counting an open session up to now. */
export function hoursOf(record: AttendanceRecord, now: Date = new Date()): number {
  if (record.total_hours != null) return record.total_hours
  if (record.date !== dateKey(now)) return 0
  return sessionsOf(record).reduce((sum, s) => {
    const end = s.clock_out_time ? parseISO(s.clock_out_time).getTime() : now.getTime()
    return sum + Math.max(end - parseISO(s.clock_in_time).getTime(), 0) / 3_600_000
  }, 0)
}

export interface WeekRow {
  employee: Employee
  days: (AttendanceRecord | "absent" | "off" | "pending")[]
  late: number
  present: number
  expected: number
  absent: number
  hours: number
  /** Share of expected days attended, or null when nothing was expected yet. */
  rate: number | null
}

/** One row per person for a Mon–Fri week: what happened each day plus totals. */
export function buildWeekRows(employees: Employee[], records: AttendanceRecord[], week: Date[], now: Date = new Date(), holidays?: PublicHolidays): WeekRow[] {
  const byEmployee = recordsByEmployee(records)
  const todayKey = dateKey(now)
  const weekKeys = week.map(dateKey)

  return activeRoster(employees).map((employee) => {
    const mine = byEmployee.get(employee.id)
    let late = 0
    let present = 0
    let expected = 0
    let absent = 0
    const days = weekKeys.map((key) => {
      const record = mine?.get(key)
      if (record) {
        present += 1
        expected += 1
        if (record.status === "late") late += 1
        return record
      }
      if (!isExpected(employee, key, holidays)) return "off" as const
      // Today only becomes an absence once the day is over.
      if (key >= todayKey) return "pending" as const
      expected += 1
      absent += 1
      return "absent" as const
    })
    let hours = 0
    for (const [key, record] of mine ?? []) {
      if (key >= weekKeys[0] && key <= dateKey(addDays(week[0], 6))) hours += hoursOf(record, now)
    }
    return { employee, days, late, present, expected, absent, hours, rate: expected > 0 ? present / expected : null }
  })
}

export function employeeDetail(employee: Pick<Employee, "job_title" | "agency">): string {
  return [employee.job_title, employee.agency?.name].filter(Boolean).join(" · ")
}

/** "1 to 5 December", or "29 Nov to 3 Dec" when the range crosses a month. */
export function rangeLabel(first: Date, last: Date, short = false): string {
  if (isSameMonth(first, last)) return `${format(first, "d")} to ${format(last, short ? "d MMM" : "d MMMM")}`
  return `${format(first, "d MMM")} to ${format(last, "d MMM")}`
}

export function weekLabel(week: Date[]): string {
  return rangeLabel(week[0], week[week.length - 1])
}

/** [id, name] for every agency that has at least one employee, by name. */
export function agencyOptions(employees: Employee[]): [string, string][] {
  const map = new Map<string, string>()
  for (const e of employees) if (e.agency) map.set(e.agency.id, e.agency.name)
  return [...map.entries()].sort((a, b) => a[1].localeCompare(b[1]))
}

/** Records belonging to one agency ("all" passes everything through). */
export function recordsInAgency(records: AttendanceRecord[], employees: Employee[], agencyId: string): AttendanceRecord[] {
  if (agencyId === "all") return records
  const agencyOf = new Map(employees.map((e) => [e.id, e.agency?.id]))
  return records.filter((r) => (agencyOf.get(r.employee_id) ?? r.employee?.agency?.id) === agencyId)
}

/** Mon–Fri dates from `from` to `to` inclusive, oldest first. */
export function workdaysBetween(from: Date, to: Date): Date[] {
  const out: Date[] = []
  for (let d = from; d <= to; d = addDays(d, 1)) if (!isWeekend(d)) out.push(d)
  return out
}
