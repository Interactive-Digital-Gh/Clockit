import type { AttendanceRecord, Employee, PersonalSchedule, PublicHolidays, WorkSchedule } from "./types"

export const SCHEDULE_NOTE = "Dated assignments take priority over public holidays and recurring schedules. Remote / unverified means the clock-in had no office verification."
export const EMPTY_PUBLIC_HOLIDAYS: PublicHolidays = Object.freeze({})
export type ReportRecord = AttendanceRecord & { planned?: string; actual?: string; schedule_check?: string; missing?: boolean }
function patternOn(schedule: WorkSchedule | null | undefined, date: string) {
  if (!schedule) return undefined
  return date >= schedule.starts_on ? schedule : schedule.previous?.findLast((p) => p.starts_on <= date)
}

export function plannedMode(schedule: WorkSchedule | null | undefined, date: string) {
  const pattern = patternOn(schedule, date)
  if (!pattern) return undefined
  const day = new Date(`${date}T12:00:00Z`)
  const weekday = (day.getUTCDay() + 6) % 7
  const week = pattern.pattern === "monthly" ? Math.floor((day.getUTCDate() - 1) / 7)
    : Math.floor((Date.parse(`${date}T00:00:00Z`) - Date.parse(`${pattern.starts_on}T00:00:00Z`)) / 604800000) % pattern.weeks.length
  return pattern.weeks[week]?.[weekday]
}
type WorkPlan = Pick<Employee, "work_schedule" | "assignments"> & Pick<PersonalSchedule, "public_holidays">

export function isWithinPlacement(employee: Pick<Employee, "date_join" | "temporary_access_ends_on" | "ritevizor_linked">, date: string) {
  if (!employee.temporary_access_ends_on && !employee.ritevizor_linked) return true
  return (!employee.date_join || date >= employee.date_join) && (!employee.temporary_access_ends_on || date <= employee.temporary_access_ends_on)
}

export function effectiveMode(plan: WorkPlan | null | undefined, date: string, holidays = plan?.public_holidays) {
  return plan?.assignments?.[date] ?? (holidays?.[date] ? "off" : plannedMode(plan?.work_schedule, date))
}

export function plannedShift(plan: WorkPlan | null | undefined, date: string) {
  const mode = effectiveMode(plan, date)
  return mode && mode !== "off" ? patternOn(plan?.work_schedule, date)?.shift_hours : undefined
}

export function recordedLocation(record: AttendanceRecord) {
  const sessions = record.sessions?.length ? record.sessions : [record]
  const onSite = sessions.some((session) => session.location_verified === true)
  const unverified = sessions.some((session) => session.location_verified !== true)
  if (!record.sessions?.length && record.location_verified === undefined) return "Unknown"
  return onSite && unverified ? "Mixed on-site / unverified" : onSite ? "On-site" : "Remote / unverified"
}

export function prepareReportRows(records: AttendanceRecord[], employees?: Employee[], range?: { start: Date; end: Date }, holidays?: PublicHolidays): ReportRecord[] {
  const roster = new Map(employees?.map((employee) => [employee.id, employee]))
  const rows = [...records] as ReportRecord[]
  if (employees && range) {
    const present = new Set(records.map((r) => `${r.employee_id}:${r.date}`))
    const day = new Date(range.start.getFullYear(), range.start.getMonth(), range.start.getDate(), 12)
    while (day <= range.end || day.toDateString() === range.end.toDateString()) {
      const date = `${day.getFullYear()}-${String(day.getMonth() + 1).padStart(2, "0")}-${String(day.getDate()).padStart(2, "0")}`
      for (const employee of employees.filter((e) => e.is_active !== false)) {
        if (isWithinPlacement(employee, date) && !present.has(`${employee.id}:${date}`)) rows.push({ id: `schedule:${employee.id}:${date}`, employee_id: employee.id, employee, date, clock_in_time: "", clock_out_time: null, status: "No clock-in", total_hours: null, missing: true })
      }
      day.setDate(day.getDate() + 1)
    }
  }
  const now = new Date()
  const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`
  return rows.map((row) => {
    const plan: WorkPlan | null | undefined = roster.get(row.employee_id) ?? row.employee
    const mode = effectiveMode(plan, row.date, holidays)
    const holiday = plan?.assignments?.[row.date] ? undefined : holidays?.[row.date]
    const actual = row.missing ? "No clock-in" : recordedLocation(row)
    const onSite = actual === "On-site" || actual === "Mixed on-site / unverified"
    const check = row.missing ? row.date > today ? "Not yet due" : mode === "off" ? "Not scheduled" : mode ? "No clock-in" : "Schedule not set"
      : mode === "office" && !onSite ? "Office expected; unverified" : mode === "remote" && onSite ? "Remote planned; on-site recorded" : mode === "off_site" && onSite ? "Off-site planned; on-site recorded" : mode === "off" ? "Off-duty clock-in" : !mode ? "Schedule not set" : "Recorded"
    return { ...row, planned: holiday ? `Public holiday: ${holiday}` : mode === "office" ? "Office" : mode === "remote" ? "Remote" : mode === "off_site" ? "Off-site" : mode === "off" ? "Off duty" : "Not set", actual, schedule_check: check }
  }).sort((a, b) => a.date.localeCompare(b.date) || (a.employee?.name ?? "").localeCompare(b.employee?.name ?? ""))
}
