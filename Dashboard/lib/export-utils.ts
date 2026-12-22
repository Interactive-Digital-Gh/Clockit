import * as XLSX from "xlsx"
import { addDays, differenceInCalendarDays, format, isSameMonth, parseISO, subDays } from "date-fns"

import { api } from "./api"
import { SHIFT_START_LABEL, activeRoster, bandCounts, bandOf, dateKey, isExpected, previousWorkday, rangeLabel, workdaysBetween } from "./attendance-insights"
import { renderReportPdf, type ReportPdfAssets, type ReportPdfModel, type ReportPdfRow } from "./report-pdf"
import type { AttendanceRecord, Employee, PublicHolidays } from "./types"
import { formatTime, ATTENDANCE_STATUS, type AttendanceStatusKey } from "./utils"

import { prepareReportRows, SCHEDULE_NOTE, type ReportRecord } from "./report-locations"

export type ExportFileFormat = "csv" | "excel" | "pdf"

export interface ExportOptions {
  employees?: Employee[]
  format: ExportFileFormat
  filename?: string
  dateRange?: { start: Date; end: Date }
  holidays?: PublicHolidays
}

function statusLabel(status: string): string {
  return ATTENDANCE_STATUS[status as AttendanceStatusKey]?.label ?? status
}

function defaultFilename(ext: string): string {
  return `attendance_report_${format(new Date(), "yyyy-MM-dd")}.${ext}`
}

// ---------------------------------------------------------------------------
// CSV
// ---------------------------------------------------------------------------

export function toCsv(records: ReportRecord[]): string {
  records = records.every((r) => r.planned) ? records : prepareReportRows(records)
  const header = ["Date", "Employee", "Email", "Agency", "Clock in", "Clock out", "Status", "Total hours", "Planned location (current schedule)", "Recorded location", "Schedule check"]
  const lines = records.map((r) =>
    [
      r.date,
      r.employee?.name ?? "",
      r.employee?.email ?? "",
      r.employee?.agency?.name ?? "",
      formatTime(r.clock_in_time),
      formatTime(r.clock_out_time),
      statusLabel(r.status),
      r.total_hours ?? "",
      r.planned ?? "Not set", r.actual ?? "Unknown", r.schedule_check ?? "",
    ]
      .map((v) => `"${String(v).replace(/"/g, '""')}"`)
      .join(",")
  )
  return [header.join(","), ...lines].join("\n")
}

export function downloadCsv(csv: string, filename: string): void {
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" })
  downloadBlob(blob, filename)
}

export function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob)
  const a = document.createElement("a")
  a.href = url
  a.download = filename
  a.click()
  window.setTimeout(() => URL.revokeObjectURL(url), 1000)
}

// ---------------------------------------------------------------------------
// Shared per-employee summary (used by Excel + PDF)
// ---------------------------------------------------------------------------

interface EmployeeSummary {
  name: string
  email: string
  agency: string
  daysPresent: number
  daysLate: number
  totalHours: number
}

function summarizeByEmployee(records: ReportRecord[]): EmployeeSummary[] {
  const map = new Map<string, EmployeeSummary>()
  for (const r of records) {
    const entry = map.get(r.employee_id) ?? {
      name: r.employee?.name ?? "Unknown",
      email: r.employee?.email ?? "",
      agency: r.employee?.agency?.name ?? "",
      daysPresent: 0,
      daysLate: 0,
      totalHours: 0,
    }
    if (r.status === "late") entry.daysLate += 1
    else entry.daysPresent += 1
    entry.totalHours += r.total_hours ?? 0
    map.set(r.employee_id, entry)
  }
  return Array.from(map.values()).sort((a, b) => a.name.localeCompare(b.name))
}

// ---------------------------------------------------------------------------
// Excel export
// ---------------------------------------------------------------------------

export function exportToExcel(records: ReportRecord[], options: Partial<ExportOptions> = {}): void {
  records = records.every((r) => r.planned) ? records : prepareReportRows(records, options.employees, options.dateRange, options.holidays)
  const filename = options.filename ?? defaultFilename("xlsx")
  const workbook = XLSX.utils.book_new()

  const recordRows = [
    ["Date", "Employee", "Email", "Agency", "Clock in", "Clock out", "Status", "Total hours", "Planned location (current schedule)", "Recorded location", "Schedule check"],
    ...records.map((r) => [
      r.date,
      r.employee?.name ?? "",
      r.employee?.email ?? "",
      r.employee?.agency?.name ?? "",
      formatTime(r.clock_in_time),
      formatTime(r.clock_out_time),
      statusLabel(r.status),
      r.total_hours ?? "",
      r.planned ?? "Not set", r.actual ?? "Unknown", r.schedule_check ?? "",
    ]),
  ]
  const recordSheet = XLSX.utils.aoa_to_sheet(recordRows)
  recordSheet["!cols"] = [
    { wch: 12 },
    { wch: 24 },
    { wch: 26 },
    { wch: 18 },
    { wch: 12 },
    { wch: 12 },
    { wch: 10 },
    { wch: 12 }, { wch: 25 }, { wch: 30 }, { wch: 35 },
  ]
  XLSX.utils.book_append_sheet(workbook, recordSheet, "Attendance Records")

  XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet([[SCHEDULE_NOTE]]), "Notes")
  const summary = summarizeByEmployee(records.filter((r) => !r.missing))
  const summaryRows = [
    ["Employee", "Email", "Agency", "Days present", "Days late", "Total hours"],
    ...summary.map((s) => [s.name, s.email, s.agency, s.daysPresent, s.daysLate, Math.round(s.totalHours * 10) / 10]),
  ]
  const summarySheet = XLSX.utils.aoa_to_sheet(summaryRows)
  summarySheet["!cols"] = [{ wch: 24 }, { wch: 26 }, { wch: 18 }, { wch: 14 }, { wch: 12 }, { wch: 14 }]
  XLSX.utils.book_append_sheet(workbook, summarySheet, "Summary")

  XLSX.writeFile(workbook, filename)
}

// ---------------------------------------------------------------------------
// PDF export — the designed report, drawn by lib/report-pdf.ts
// ---------------------------------------------------------------------------

const ordinal = (day: number) => `${day}${day % 100 >= 11 && day % 100 <= 13 ? "th" : ["th", "st", "nd", "rd"][day % 10] ?? "th"}`

/** "19th", "17th and 18th" or "16th to 20th"; month names when the report spans months. */
function describeDates(dates: Date[], everyWorkday: boolean, oneMonth: boolean): string {
  const label = (d: Date) => (oneMonth ? ordinal(d.getDate()) : format(d, "d MMM"))
  if (dates.length > 2 && everyWorkday) return `${label(dates[0])} to ${label(dates[dates.length - 1])}`
  const shown = dates.slice(0, 8).map(label)
  if (dates.length > 8) return `${shown.join(", ")} and ${dates.length - 8} more`
  return shown.length < 2 ? shown.join("") : `${shown.slice(0, -1).join(", ")} and ${shown[shown.length - 1]}`
}

async function buildReportModel(records: AttendanceRecord[], options: Partial<ExportOptions>): Promise<ReportPdfModel> {
  const dates = records.map((r) => r.date).sort()
  const start = options.dateRange?.start ?? (dates.length ? parseISO(dates[0]) : new Date())
  const end = options.dateRange?.end ?? (dates.length ? parseISO(dates[dates.length - 1]) : start)
  const startKey = dateKey(start)
  const endKey = dateKey(end)
  const todayKey = dateKey(new Date())
  const inRange = records.filter((r) => r.date >= startKey && r.date <= endKey)
  const workdays = workdaysBetween(parseISO(startKey), parseISO(endKey))
  const span = differenceInCalendarDays(parseISO(endKey), parseISO(startKey)) + 1
  const oneMonth = isSameMonth(start, end)

  // Without a roster there is nobody to call absent: the report covers the people who clocked in.
  const roster: Employee[] = options.employees
    ? activeRoster(options.employees)
    : [...new Map(inRange.filter((r) => r.employee).map((r) => [r.employee_id, { ...r.employee, id: r.employee_id } as Employee])).values()]
  const mine = new Map<string, Map<string, AttendanceRecord>>()
  for (const record of inRange) {
    if (!mine.has(record.employee_id)) mine.set(record.employee_id, new Map())
    mine.get(record.employee_id)!.set(record.date, record)
  }

  const rows: ReportPdfRow[] = roster.map((employee) => {
    const days = mine.get(employee.id)
    const bands: ReportPdfRow["bands"] = [0, 0, 0, 0]
    for (const record of days?.values() ?? []) bands[bandOf(record)] += 1
    // Today only becomes an absence once the day is over.
    const expected = options.employees ? workdays.filter((d) => dateKey(d) < todayKey && isExpected(employee, dateKey(d), options.holidays)) : []
    const missed = expected.filter((d) => !days?.has(dateKey(d)))
    return {
      name: employee.name,
      agency: employee.agency?.name ?? "",
      bands,
      present: days?.size ?? 0,
      absent: missed.length,
      absentDates: describeDates(missed, missed.length === workdays.length, oneMonth),
    }
  }).sort((a, b) => a.agency.localeCompare(b.agency) || a.name.localeCompare(b.name))

  const weekly = span >= 5 && span <= 7 && workdays.length === 5
  const noun = span === 1 ? "day" : weekly ? "week" : "period"
  const previousStart = span === 1 ? previousWorkday(start, options.holidays) : subDays(start, weekly ? 7 : span)
  const previousEnd = span === 1 ? previousStart : addDays(previousStart, span - 1)
  const periodLabel = (from: Date, to: Date, short = false) =>
    dateKey(from) === dateKey(to) ? format(from, short ? "d MMM" : "d MMMM") : rangeLabel(from, to, short)

  let previous: ReportPdfModel["previous"] = null
  try {
    const ids = new Set(roster.map((employee) => employee.id))
    const earlier = await api.attendance({ date_from: dateKey(previousStart), date_to: dateKey(previousEnd) })
    previous = {
      label: periodLabel(previousStart, previousEnd),
      short: periodLabel(previousStart, previousEnd, true),
      counts: bandCounts(earlier.filter((r) => ids.has(r.employee_id))),
    }
  } catch {
    // The comparison is optional; the report still stands without it.
  }

  const agencies = new Set(rows.map((row) => row.agency).filter(Boolean))
  return {
    title: span === 1 ? "Daily attendance report" : weekly ? "Weekly attendance report" : "Attendance report",
    period: `${periodLabel(start, end)} ${format(end, "yyyy")}`,
    scope: agencies.size === 1 ? [...agencies][0] : "All agencies",
    noun,
    workingDays: Math.max(1, workdays.length),
    shiftStart: inRange.some((record) => record.scheduled_start_at) ? null : SHIFT_START_LABEL,
    current: { label: periodLabel(start, end), short: periodLabel(start, end, true), counts: bandCounts(inRange) },
    previous,
    rows,
  }
}

function toBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer)
  let binary = ""
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return btoa(binary)
}

/** The soft blue glow behind the page header, as a transparent PNG. */
function headerWash(): string | undefined {
  const canvas = document.createElement("canvas")
  canvas.width = 794
  canvas.height = 190
  const context = canvas.getContext("2d")
  if (!context) return undefined
  context.scale(1, 0.5)
  const glow = context.createRadialGradient(550, -140, 0, 550, -140, 470)
  glow.addColorStop(0, "rgba(178, 195, 226, 0.6)")
  glow.addColorStop(1, "rgba(178, 195, 226, 0)")
  context.fillStyle = glow
  context.fillRect(0, -200, 794, 600)
  return canvas.toDataURL("image/png")
}

/** Fonts and logo for the PDF. Anything that fails to load is left out and the report falls back to plain type. */
async function loadReportAssets(): Promise<ReportPdfAssets> {
  const binary = (url: URL | string) => fetch(url).then((res) => (res.ok ? res.arrayBuffer() : Promise.reject())).then(toBase64).catch(() => undefined)
  const [bodyFont, headingFont, logo] = await Promise.all([
    binary(new URL("../app/fonts/Onest-Variable.ttf", import.meta.url)),
    binary(new URL("../app/fonts/SchibstedGrotesk-Variable.ttf", import.meta.url)),
    binary("/clockit-mark.png"),
  ])
  return { bodyFont, headingFont, logo: logo && `data:image/png;base64,${logo}`, wash: headerWash() }
}

export async function exportToPDF(records: AttendanceRecord[], options: Partial<ExportOptions> = {}): Promise<void> {
  const [model, assets] = await Promise.all([buildReportModel(records, options), loadReportAssets()])
  renderReportPdf(model, assets).save(options.filename ?? defaultFilename("pdf"))
}

// ---------------------------------------------------------------------------
// Entry point
// ---------------------------------------------------------------------------

export async function exportAttendanceReport(source: AttendanceRecord[], options: ExportOptions): Promise<void> {
  const records = prepareReportRows(source, options.employees, options.dateRange, options.holidays)
  if (!records || records.length === 0) {
    throw new Error("No records to export")
  }

  switch (options.format) {
    case "csv":
      downloadCsv(toCsv(records), options.filename ?? defaultFilename("csv"))
      break
    case "excel":
      exportToExcel(records, options)
      break
    case "pdf":
      await exportToPDF(source, options)
      break
    default:
      throw new Error(`Unsupported export format: ${options.format}`)
  }
}
