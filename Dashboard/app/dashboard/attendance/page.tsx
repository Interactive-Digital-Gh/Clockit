"use client"

import { Suspense, useMemo, useState } from "react"
import { useSearchParams } from "next/navigation"
import { addDays, format, isSameDay } from "date-fns"
import { Calendar, ChevronRight, Megaphone, X } from "lucide-react"

import { PageHeader } from "@/components/ui/page-header"
import { SearchInput } from "@/components/ui/search-input"
import { Button } from "@/components/ui/button"
import { AgencyPill } from "@/components/agency-pill"
import {
  FilterChip,
  InitialsAvatar,
  Pager,
  PeriodStepper,
  PersonCell,
  SectionCard,
  SectionHeader,
  TONE_CLASS,
  type Tone,
} from "@/components/ui/section-card"
import { ExportMenu } from "@/components/export-menu"
import { EmployeeClockInDialog } from "@/components/employee-clock-in-dialog"
import { PublicHolidaysDialog } from "@/components/public-holidays-dialog"
import { ASSISTED_CLOCK_IN_ROLE, LOCATION_TITLE } from "@/components/session-details"
import { SecurityShiftCheckIns } from "@/components/security-shift-check-ins"
import { RequireRole } from "@/components/require-role"
import { useAttendanceRange, useEmployees } from "@/hooks/use-attendance"
import {
  SHIFT_START_LABEL,
  SHIFT_START_MINUTES,
  agencyOptions,
  average,
  buildWeekRows,
  clockOf,
  countWord,
  dateKey,
  employeeDetail,
  formatClock,
  minutesOfDay,
  sessionsOf,
  weekLabel,
  wholeHours,
  workWeek,
  type WeekRow,
} from "@/lib/attendance-insights"
import { cn, pluralize } from "@/lib/utils"
import { EMPTY_PUBLIC_HOLIDAYS } from "@/lib/report-locations"
import { VIEW_ALL_ROLES, type AttendanceRecord, type PublicHolidays } from "@/lib/types"

const PAGE_SIZE = 8
const ghanaTime = new Intl.DateTimeFormat("en-GB", { timeZone: "Africa/Accra", hour: "2-digit", minute: "2-digit" })

type Filter = "everyone" | "late" | "absent"

export default function AttendancePage() {
  return (
    <RequireRole allowed={VIEW_ALL_ROLES}>
      {(profile) => (
        <Suspense>
          <AttendancePageContent
            holidays={profile.public_holidays ?? EMPTY_PUBLIC_HOLIDAYS}
            canClockInEmployees={profile.role === "hr" || profile.role === "front_desk"}
          />
        </Suspense>
      )}
    </RequireRole>
  )
}

function AttendancePageContent({ holidays, canClockInEmployees }: {
  holidays: PublicHolidays
  canClockInEmployees: boolean
}) {
  const [now, setNow] = useState(() => new Date())
  const [anchor, setAnchor] = useState(now)
  const [agencyFilter, setAgencyFilter] = useState("all")
  const [filter, setFilter] = useState<Filter>("everyone")
  const [search, setSearch] = useState("")
  const [page, setPage] = useState(1)
  // Today's "See their week" links here with ?person=<id>.
  const [selectedId, setSelectedId] = useState<string | null>(useSearchParams().get("person"))

  const week = useMemo(() => workWeek(anchor), [anchor])
  const weekEnd = addDays(week[0], 6)
  const isCurrentWeek = isSameDay(week[0], workWeek(now)[0])

  const { employees, isLoading: employeesLoading } = useEmployees()
  const { records, isLoading: recordsLoading, refresh } = useAttendanceRange(dateKey(week[0]), dateKey(weekEnd))
  const isLoading = employeesLoading || recordsLoading

  const agencies = useMemo(() => agencyOptions(employees), [employees])
  const agencyName = agencyFilter === "all" ? "All agencies" : (agencies.find(([id]) => id === agencyFilter)?.[1] ?? "All agencies")

  const allRows = useMemo(() => buildWeekRows(employees, records, week, now, holidays), [employees, records, week, now, holidays])
  const scopedRows = useMemo(
    () => (agencyFilter === "all" ? allRows : allRows.filter((r) => r.employee.agency?.id === agencyFilter)),
    [allRows, agencyFilter]
  )
  const visible = useMemo(() => {
    const q = search.trim().toLowerCase()
    return scopedRows.filter((row) => {
      if (filter === "late" && row.late === 0) return false
      if (filter === "absent" && row.absent === 0) return false
      return !q || row.employee.name.toLowerCase().includes(q)
    })
  }, [scopedRows, filter, search])

  const pageCount = Math.max(1, Math.ceil(visible.length / PAGE_SIZE))
  const currentPage = Math.min(page, pageCount)
  const pageRows = visible.slice((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE)

  const selected = selectedId ? (allRows.find((r) => r.employee.id === selectedId) ?? null) : null
  const isOpen = !!selected

  const exportRecords = useMemo(() => {
    const ids = new Set(visible.map((r) => r.employee.id))
    return records.filter((r) => ids.has(r.employee_id))
  }, [records, visible])
  const exportRoster = useMemo(() => visible.map((r) => r.employee), [visible])

  const resetPage = <T,>(setter: (value: T) => void) => (value: T) => {
    setter(value)
    setPage(1)
  }
  const step = (days: number) => {
    setAnchor((prev) => addDays(prev, days))
    setPage(1)
  }

  return (
    <div className="flex flex-col gap-4">
      <PageHeader
        title="Attendance"
        description={`${agencyName} · ${scopedRows.length} ${pluralize(scopedRows.length, "person", "people")}`}
        className="pb-1"
      >
        {canClockInEmployees && (
          <EmployeeClockInDialog employees={employees} selectedId={selectedId} onClockIn={(employeeId) => {
            const currentTime = new Date()
            setNow(currentTime)
            if (!isSameDay(week[0], workWeek(currentTime)[0])) setAnchor(currentTime)
            setSelectedId(employeeId)
            refresh()
          }} />
        )}
        <AgencyPill value={agencyFilter} onChange={resetPage(setAgencyFilter)} agencies={agencies} />
        <PublicHolidaysDialog holidays={holidays} />
        <ExportMenu
          holidays={holidays}
          records={exportRecords}
          employees={exportRoster}
          dateRange={{ start: week[0], end: weekEnd }}
          filenamePrefix="attendance"
          size="lg"
        />
        <SearchInput
          inputId="attendance-search"
          placeholder="Quick search"
          aria-label="Search people by name"
          value={search}
          onChange={(e) => resetPage(setSearch)(e.target.value)}
          containerClassName="w-full flex-none sm:w-[280px]"
        />
      </PageHeader>

      <div className={cn("grid items-start gap-4", isOpen && "xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]")}>
        <SectionCard>
          <div className="px-6 pt-6">
            <SectionHeader icon={Calendar} title={isCurrentWeek ? "This week" : `Week of ${format(week[0], "d MMMM")}`}>
              <PeriodStepper
                label={weekLabel(week)}
                onPrevious={() => step(-7)}
                onNext={() => step(7)}
                nextDisabled={isCurrentWeek}
                className="w-[196px]"
              />
            </SectionHeader>
            <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 pt-4 pb-4">
              <div className="flex flex-wrap gap-2">
                <FilterChip active={filter === "everyone"} onClick={() => resetPage(setFilter)("everyone")}>
                  Everyone
                </FilterChip>
                <FilterChip active={filter === "late"} onClick={() => resetPage(setFilter)("late")}>
                  Late this week
                </FilterChip>
                <FilterChip active={filter === "absent"} onClick={() => resetPage(setFilter)("absent")}>
                  Absent
                </FilterChip>
              </div>
              {!isOpen && (
                <p className="text-[13px] leading-[18px] tracking-[0.1px] text-ink-tertiary">
                  Tap a person to see their day by day
                </p>
              )}
            </div>
          </div>

          <div className="overflow-x-auto border-t border-line">
            <table className={cn("w-full text-left text-sm leading-5", isOpen ? "min-w-[600px]" : "min-w-[1080px]")}>
              <thead>
                <tr className="border-b border-line text-ink-tertiary [&>th]:py-3.5 [&>th]:font-normal">
                  <th className="pl-6">Name</th>
                  {week.map((day) => (
                    <th key={day.toISOString()} className={cn("px-1.5 text-center", isSameDay(day, now) && "text-ink")}>
                      {format(day, "EEE d")}
                      {holidays[dateKey(day)] && <span className="block text-xs text-brand" title={holidays[dateKey(day)]}>Holiday</span>}
                    </th>
                  ))}
                  {!isOpen && <th className="pl-6">Late</th>}
                  <th className={cn(isOpen && "pr-6 text-right")}>Hours</th>
                  {!isOpen && <th colSpan={2}>Attendance</th>}
                </tr>
              </thead>
              <tbody>
                {pageRows.map((row) => (
                  <WeekTableRow
                    key={row.employee.id}
                    row={row}
                    compact={isOpen}
                    selected={row.employee.id === selectedId}
                    onSelect={() => setSelectedId(row.employee.id === selectedId ? null : row.employee.id)}
                  />
                ))}
              </tbody>
            </table>
            {pageRows.length === 0 && (
              <p className="px-6 py-12 text-center text-sm text-ink-tertiary">
                {isLoading
                  ? "Loading the week…"
                  : filter === "late"
                    ? "Nobody was late this week."
                    : filter === "absent"
                      ? "Nobody was absent this week."
                      : "No one matches your search."}
              </p>
            )}
          </div>
          <Pager
            page={currentPage}
            pageSize={PAGE_SIZE}
            total={visible.length}
            onPageChange={setPage}
            className="border-t border-line px-6 py-4"
          />
        </SectionCard>

        {selected && (
          <PersonPanel
            row={selected}
            week={week}
            now={now}
            weekendRecords={records.filter((record) => record.employee_id === selectedId && record.date > dateKey(week[4]))}
            onClose={() => setSelectedId(null)}
          />
        )}
      </div>
    </div>
  )
}

function DayChip({ day, compact }: { day: WeekRow["days"][number]; compact: boolean }) {
  if (day === "pending" || day === "off") return <span className="text-ink-tertiary">—</span>
  const tone: Tone = day === "absent" ? "neutral" : day.status === "late" ? "warning" : "success"
  return (
    <span
      className={cn(
        "inline-flex h-[30px] items-center justify-center rounded-[10px] text-xs leading-4 font-semibold tracking-[0.2px] tabular-nums",
        compact ? "w-16" : "w-[88px]",
        TONE_CLASS[tone]
      )}
    >
      {day === "absent" ? "Absent" : clockOf(day.clock_in_time)}
    </span>
  )
}

function WeekTableRow({
  row,
  compact,
  selected,
  onSelect,
}: {
  row: WeekRow
  compact: boolean
  selected: boolean
  onSelect: () => void
}) {
  const percent = row.rate == null ? null : Math.round(row.rate * 100)
  return (
    <tr
      tabIndex={0}
      aria-selected={selected}
      onClick={onSelect}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault()
          onSelect()
        }
      }}
      className={cn(
        "cursor-pointer border-b border-line outline-none transition-colors last:border-0 hover:bg-canvas focus-visible:bg-canvas [&>td]:py-[17px]",
        selected && "bg-canvas"
      )}
    >
      <td className="relative max-w-[300px] pl-6">
        {selected && <span aria-hidden="true" className="absolute inset-y-4 left-0 w-[3px] rounded-sm bg-brand" />}
        <PersonCell name={row.employee.name} detail={employeeDetail(row.employee)} />
      </td>
      {row.days.map((day, i) => (
        <td key={i} className="px-1.5 text-center">
          <DayChip day={day} compact={compact} />
        </td>
      ))}
      {!compact && (
        <td className={cn("pl-6 font-medium tabular-nums", row.late > 0 ? "text-warning-text" : "text-ink")}>{row.late}</td>
      )}
      <td className={cn("font-medium text-ink tabular-nums", compact && "pr-6 text-right")}>{wholeHours(row.hours)}</td>
      {!compact && (
        <>
          <td>
            {percent == null ? (
              <span className="text-ink-tertiary">—</span>
            ) : (
              <span className="flex items-center gap-3">
                <span className="h-1.5 w-[120px] overflow-hidden rounded-full bg-subtle">
                  <span
                    className={cn("block h-full rounded-full", percent === 100 ? "bg-brand" : "bg-warning-solid")}
                    style={{ width: `${percent}%` }}
                  />
                </span>
                <span className="text-xs leading-4 font-semibold tracking-[0.2px] text-ink tabular-nums">{percent}%</span>
              </span>
            )}
          </td>
          <td className="w-12 pr-6 text-right">
            <ChevronRight className="ml-auto size-5 text-ink-tertiary" aria-hidden="true" />
          </td>
        </>
      )}
    </tr>
  )
}

// The day-by-day timeline runs 07:00 to 19:00.
const TIMELINE_START = 7 * 60
const TIMELINE_END = 19 * 60
const TIMELINE_TICKS = [7, 10, 13, 16, 19]

function StatTile({ label, value, warn }: { label: string; value: string; warn?: boolean }) {
  return (
    <div className="rounded-[18px] border border-line bg-canvas px-[17px] pt-[15px] pb-5">
      <p className="text-[13px] leading-[18px] tracking-[0.1px] text-ink-secondary">{label}</p>
      <p className={cn("pt-2.5 text-[32px] leading-none font-light tracking-[-0.96px] tabular-nums", warn ? "text-warning-text" : "text-ink")}>
        {value}
      </p>
    </div>
  )
}

function DayTimeline({ record, isToday, now, fullDay }: { record: AttendanceRecord; isToday: boolean; now: Date; fullDay: boolean }) {
  const sessions = sessionsOf(record)
  const dayStart = Date.parse(`${record.date}T00:00:00Z`)
  const lower = fullDay ? 0 : TIMELINE_START
  const upper = fullDay ? 24 * 60 : TIMELINE_END
  const position = (minutes: number) => ((Math.min(Math.max(minutes, lower), upper) - lower) / (upper - lower)) * 100
  const minute = (timestamp: string) => fullDay ? (Date.parse(timestamp) - dayStart) / 60_000 : minutesOfDay(timestamp)
  const nowMinutes = minute(now.toISOString())
  const firstIn = minute(sessions[0].clock_in_time)
  const start = record.scheduled_start_at ? minute(record.scheduled_start_at) : SHIFT_START_MINUTES
  const openOvernight = Boolean(record.scheduled_end_at && record.scheduled_end_at.slice(0, 10) > record.date
    && now.toISOString().slice(0, 10) <= record.scheduled_end_at.slice(0, 10))
  const spans = sessions.map((s) => ({
    start: minute(s.clock_in_time),
    // An open session runs to now today; on a past day its end is unknown, so it gets no width.
    end: s.clock_out_time ? minute(s.clock_out_time) : isToday || openOvernight ? nowMinutes : minute(s.clock_in_time),
    open: !s.clock_out_time,
  }))
  const stillIn = (isToday || openOvernight) && spans[spans.length - 1].open

  return (
    <div className="relative mt-2.5">
      <div className="relative h-3.5 overflow-hidden rounded-full border border-line bg-canvas">
        {record.status === "late" && firstIn > start && (
          <span
            className="absolute inset-y-0 bg-[var(--chart-5)]"
            style={{ left: `${position(start)}%`, width: `${position(firstIn) - position(start)}%` }}
          />
        )}
        {spans.map((span, i) => (
          <span
            key={i}
            className="absolute inset-y-0 bg-brand-300"
            style={{ left: `${position(span.start)}%`, width: `${Math.max(position(span.end) - position(span.start), 0)}%` }}
          />
        ))}
        {spans.slice(1).map((span, i) => (
          <span
            key={`break-${i}`}
            className="absolute inset-y-0 bg-subtle"
            style={{ left: `${position(spans[i].end)}%`, width: `${Math.max(position(span.start) - position(spans[i].end), 0)}%` }}
          />
        ))}
      </div>
      {stillIn && (
        <span
          aria-hidden="true"
          className="absolute top-1/2 size-3 -translate-x-1/2 -translate-y-1/2 rounded-full border-[3px] border-brand bg-card"
          style={{ left: `${position(nowMinutes)}%` }}
        />
      )}
    </div>
  )
}

function PersonPanel({ row, week, now, weekendRecords, onClose }: {
  row: WeekRow
  week: Date[]
  now: Date
  weekendRecords: AttendanceRecord[]
  onClose: () => void
}) {
  const { employee } = row
  const firstName = employee.name.split(" ")[0]
  const todayKey = dateKey(now)
  const worked = row.days.filter((d): d is AttendanceRecord => typeof d !== "string")
  const averageArrival = average(worked.map((r) => minutesOfDay(r.clock_in_time)))
  // Newest first, and only days that have happened.
  const days = [
    ...week.map((date, i) => ({ date, entry: row.days[i] })),
    ...[5, 6].map((offset) => {
      const date = addDays(week[0], offset)
      const entry = weekendRecords.find((record) => record.date === dateKey(date)) ?? ("off" as const)
      return { date, entry }
    }),
  ]
    .filter(({ date, entry }) => dateKey(date) <= todayKey && entry !== "off")
    .reverse()
  const fullDay = days.some(({ entry }) => typeof entry !== "string" && !!entry.scheduled_start_at)

  const summary =
    row.late > 0
      ? `${firstName} has been late ${countWord(row.late)} ${pluralize(row.late, "day")} this week.`
      : row.absent > 0
        ? `${firstName} has missed ${countWord(row.absent)} ${pluralize(row.absent, "day")} this week.`
        : row.present > 0
          ? `${firstName} has been on time every day this week.`
          : `${firstName} has not clocked in this week.`

  return (
    <SectionCard aria-label={`${employee.name}, day by day`} className="p-6">
      <div className="flex items-start gap-4">
        <InitialsAvatar name={employee.name} className="size-14" />
        <div className="min-w-0 flex-1 pt-0.5">
          <h2 className="truncate text-xl leading-7 font-semibold tracking-[-0.2px] text-ink">{employee.name}</h2>
          <p className="truncate pt-1 text-[13px] leading-[18px] tracking-[0.1px] text-ink-tertiary">
            {[employeeDetail(employee), employee.emp_id].filter(Boolean).join(" · ") || "No agency set"}
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-2 pt-1.5">
          {employee.email && (
            <Button variant="outline" render={<a href={`mailto:${employee.email}`} />} nativeButton={false}>
              <Megaphone className="size-[18px]" />
              Message
            </Button>
          )}
          <button
            type="button"
            aria-label="Close"
            onClick={onClose}
            className="flex size-10 items-center justify-center rounded-full border border-line-strong bg-card text-ink transition-colors outline-none hover:bg-subtle focus-visible:ring-3 focus-visible:ring-ring/40"
          >
            <X className="size-[18px]" aria-hidden="true" />
          </button>
        </div>
      </div>

      <div className="mt-5 grid grid-cols-2 gap-4 border-t border-line pt-5">
        <StatTile label="Days present" value={`${row.present} of ${row.expected}`} />
        <StatTile label="Late" value={`${row.late} ${pluralize(row.late, "time")}`} warn={row.late > 0} />
        <StatTile label="Average arrival" value={formatClock(averageArrival)} />
        <StatTile label="Hours this week" value={wholeHours(row.hours)} />
      </div>

      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 pt-9">
        <h3 className="text-lg leading-[26px] font-semibold text-ink">Day by day</h3>
        <ul className="flex gap-4 text-[13px] leading-[18px] tracking-[0.1px] text-ink-secondary">
          {[
            ["Working", "bg-brand-300"],
            ["Break", "bg-subtle"],
            ["Late", "bg-[var(--chart-5)]"],
          ].map(([label, color]) => (
            <li key={label} className="flex items-center gap-1.5">
              <span className={cn("size-2.5 rounded-[3px]", color)} />
              {label}
            </li>
          ))}
        </ul>
      </div>
      <div aria-hidden="true" className="flex justify-between pt-3 text-xs leading-4 tracking-[0.2px] text-ink-tertiary tabular-nums">
        {(fullDay ? [0, 6, 12, 18, 24] : TIMELINE_TICKS).map((hour) => (
          <span key={hour}>{String(hour).padStart(2, "0")}:00</span>
        ))}
      </div>

      <ul>
        {days.map(({ date, entry }) => {
          const isToday = dateKey(date) === todayKey
          const record = typeof entry === "string" ? null : entry
          const assistedBy = ASSISTED_CLOCK_IN_ROLE[record?.verification_source ?? "off_site"]
          const location = assistedBy ? ` · ${assistedBy}-assisted` : record?.location_verified === false ? " · Remote" : ""
          const overnight = Boolean(record?.scheduled_end_at?.slice(0, 10) === todayKey)
          const clockOutTime = record?.clock_out_time
          const departure = clockOutTime
            ? clockOf(clockOutTime) + (record?.scheduled_end_at && clockOutTime.slice(0, 10) > record.date ? " (+1 day)" : "")
            : isToday || overnight ? "Still in" : "—"
          return (
            <li key={date.toISOString()} className="border-b border-line pt-4 pb-3.5">
              <div className="flex items-baseline justify-between gap-3">
                <p className="text-sm leading-5 font-medium text-ink">
                  {isToday ? `Today, ${format(date, "EEE d")}` : format(date, "EEE d")}
                </p>
                <p
                  className="text-[13px] leading-[18px] tracking-[0.1px] text-ink-tertiary tabular-nums"
                  title={record ? LOCATION_TITLE[record.verification_source ?? "off_site"] : undefined}
                >
                  {record
                    ? `In ${clockOf(record.clock_in_time)} · Out ${departure}${location}`
                    : isToday
                      ? "Not in yet"
                      : "Absent"}
                </p>
              </div>
              {record ? (
                <>
                  <DayTimeline record={record} isToday={isToday} now={now} fullDay={fullDay} />
                  {record.shift_check_ins && <div className="mt-3"><SecurityShiftCheckIns record={record} now={now} /></div>}
                </>
              ) : (
                <div className="mt-2.5 h-3.5 rounded-full border border-line bg-canvas" />
              )}
              {record?.sessions?.filter((session) => session.clocked_in_by).map((session) => (
                <div key={session.id} className="mt-2 text-sm text-ink-secondary">
                  <p className="wrap-anywhere">
                    <span className="font-medium text-ink">
                      {ASSISTED_CLOCK_IN_ROLE[session.verification_source] ?? "Assisted"} clock-in at {ghanaTime.format(new Date(session.clock_in_time))} GMT
                    </span>
                    {session.created_at && ` · Entered at ${ghanaTime.format(new Date(session.created_at))} GMT`} · {session.clocked_in_by}
                  </p>
                  <p className="whitespace-pre-wrap wrap-anywhere">{session.clock_in_reason}</p>
                </div>
              ))}
              {record?.late_reason && (
                <p className="mt-2 text-sm whitespace-pre-wrap wrap-anywhere text-ink-secondary">
                  <span className="font-medium text-ink">Late reason</span> · {record.late_reason}
                </p>
              )}
              {record?.work_location_note && (
                <p className="mt-2 text-sm whitespace-pre-wrap wrap-anywhere text-ink-secondary">
                  <span className="font-medium text-ink">Work location note</span> · {record.work_location_note}
                </p>
              )}
              {record?.work_location_note_required && !record.work_location_note && (
                <p className="mt-2 text-sm text-warning-text">Work location note pending</p>
              )}
            </li>
          )
        })}
      </ul>
      {days.length === 0 && <p className="pt-4 text-sm text-ink-tertiary">Nothing to show for this week yet.</p>}

      <p className="pt-5 text-sm leading-5 text-ink-secondary">
        {summary} {fullDay ? "Lateness uses the scheduled start for each shift." : `Shift starts at ${SHIFT_START_LABEL}.`}
      </p>
    </SectionCard>
  )
}
