"use client"

import { useMemo, useState } from "react"
import Link from "next/link"
import { format, isSameDay, startOfWeek, subDays } from "date-fns"
import { Area, AreaChart, CartesianGrid, ReferenceLine, XAxis, YAxis } from "recharts"
import { Clock, MoreHorizontal, Timer, UsersRound } from "lucide-react"

import { PageHeader } from "@/components/ui/page-header"
import { SearchInput } from "@/components/ui/search-input"
import { ChartContainer, ChartTooltip, type ChartConfig } from "@/components/ui/chart"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { FilterChip, Pager, PersonCell, SectionCard, SectionHeader, TonePill, type Tone } from "@/components/ui/section-card"
import { ExportMenu } from "@/components/export-menu"
import { useAttendanceRange, useEmployees } from "@/hooks/use-attendance"
import {
  SHIFT_START_MINUTES,
  activeRoster,
  average,
  clockOf,
  countWord,
  dateKey,
  formatClock,
  isExpected,
  lateStreak,
  minutesOfDay,
  previousWorkday,
  recordsByEmployee,
  workWeek,
} from "@/lib/attendance-insights"
import { pluralize } from "@/lib/utils"
import type { AttendanceRecord, Employee, PublicHolidays } from "@/lib/types"

const POLL_MS = 30_000
const PAGE_SIZE = 8

type Filter = "all" | "late" | "not_in"

interface TodayRow {
  employee: Pick<Employee, "id" | "name" | "email"> & Partial<Pick<Employee, "emp_id" | "agency">>
  record: AttendanceRecord | null
  streak: number
}

const chartConfig = {
  average: { label: "Average clock-in", color: "var(--hr-bg-brand)" },
} satisfies ChartConfig

export function TodayView({ holidays }: { holidays: PublicHolidays }) {
  // One "now" per mount keeps every derived value on the same day.
  const [now] = useState(() => new Date())
  const todayKey = dateKey(now)
  const week = useMemo(() => workWeek(now), [now])
  // A week of history before this Monday feeds "vs yesterday" and late streaks.
  const from = dateKey(subDays(startOfWeek(now, { weekStartsOn: 1 }), 7))

  const { employees, isLoading: employeesLoading } = useEmployees()
  const { records, isLoading: recordsLoading } = useAttendanceRange(from, todayKey, POLL_MS)
  const isLoading = employeesLoading || recordsLoading

  const [search, setSearch] = useState("")
  const [filter, setFilter] = useState<Filter>("all")
  const [page, setPage] = useState(1)

  const roster = useMemo(() => activeRoster(employees), [employees])
  const byEmployee = useMemo(() => recordsByEmployee(records), [records])
  const todayRecords = useMemo(() => records.filter((r) => r.date === todayKey), [records, todayKey])

  const rows = useMemo<TodayRow[]>(() => {
    const seen = new Set<string>()
    const out: TodayRow[] = []
    for (const employee of roster) {
      seen.add(employee.id)
      const record = byEmployee.get(employee.id)?.get(todayKey) ?? null
      if (!record && !isExpected(employee, todayKey, holidays)) continue
      out.push({ employee, record, streak: record ? lateStreak(byEmployee.get(employee.id), now, holidays) : 0 })
    }
    // Clock-ins from anyone no longer on the active roster still belong on today's list.
    for (const record of todayRecords) {
      if (seen.has(record.employee_id) || !record.employee) continue
      out.push({ employee: record.employee, record, streak: lateStreak(byEmployee.get(record.employee_id), now, holidays) })
    }
    return out.sort((a, b) => {
      if (a.record && b.record) return b.record.clock_in_time.localeCompare(a.record.clock_in_time)
      if (a.record || b.record) return a.record ? -1 : 1
      return a.employee.name.localeCompare(b.employee.name)
    })
  }, [roster, byEmployee, todayRecords, todayKey, now, holidays])

  const counts = useMemo(() => {
    const inToday = rows.filter((r) => r.record).length
    const late = rows.filter((r) => r.record?.status === "late").length
    return { total: rows.length, inToday, late, onTime: inToday - late, notIn: rows.length - inToday }
  }, [rows])

  const visible = useMemo(() => {
    const q = search.trim().toLowerCase()
    return rows.filter((row) => {
      if (filter === "late" && row.record?.status !== "late") return false
      if (filter === "not_in" && row.record) return false
      return !q || row.employee.name.toLowerCase().includes(q)
    })
  }, [rows, filter, search])

  const pageCount = Math.max(1, Math.ceil(visible.length / PAGE_SIZE))
  const currentPage = Math.min(page, pageCount)
  const pageRows = visible.slice((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE)

  const previous = previousWorkday(now, holidays)
  const previousCount = records.filter((r) => r.date === dateKey(previous)).length
  const delta = counts.inToday - previousCount
  const previousLabel = isSameDay(previous, subDays(now, 1)) ? "yesterday" : format(previous, "EEEE")

  const weekStats = useMemo(() => {
    const weekKeys = week.map(dateKey)
    const inWeek = records.filter((r) => weekKeys.includes(r.date))
    const points = week.map((day) => {
      const dayRecords = inWeek.filter((r) => r.date === dateKey(day))
      return {
        day: format(day, "EEE"),
        fullDay: format(day, "EEEE"),
        isToday: isSameDay(day, now),
        average: average(dayRecords.map((r) => minutesOfDay(r.clock_in_time))),
      }
    })
    return {
      points,
      clockIn: average(inWeek.map((r) => minutesOfDay(r.clock_in_time))),
      clockOut: average(inWeek.filter((r) => r.clock_out_time).map((r) => minutesOfDay(r.clock_out_time!))),
    }
  }, [records, week, now])

  const selectFilter = (next: Filter) => {
    setFilter(next)
    setPage(1)
  }

  return (
    <div className="flex flex-col gap-4">
      <PageHeader title="Today" description={format(now, "EEEE, d MMMM")} className="pb-1">
        <SearchInput
          inputId="today-search"
          placeholder="Quick search"
          aria-label="Search today's clock-ins by name"
          value={search}
          onChange={(e) => {
            setSearch(e.target.value)
            setPage(1)
          }}
          containerClassName="w-full flex-none sm:w-[280px]"
        />
      </PageHeader>

      <div className="grid gap-4 xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)_minmax(0,1fr)]">
        <ArrivalTimesCard stats={weekStats} />
        <InTodayCard counts={counts} delta={delta} previousLabel={previousLabel} isLoading={isLoading} />
        <LateWatchCard rows={rows} late={counts.late} isLoading={isLoading} />
      </div>

      <SectionCard>
        <div className="px-6 pt-6">
          <SectionHeader icon={Clock} title="Clock-ins today">
            <ExportMenu
              holidays={holidays}
              records={todayRecords}
              employees={roster}
              dateRange={{ start: now, end: now }}
              filenamePrefix="clock_ins_today"
            />
          </SectionHeader>
          <div className="flex flex-wrap gap-2 pt-4 pb-4">
            <FilterChip active={filter === "all"} onClick={() => selectFilter("all")}>
              All {counts.total}
            </FilterChip>
            <FilterChip active={filter === "late"} onClick={() => selectFilter("late")}>
              Late {counts.late}
            </FilterChip>
            <FilterChip active={filter === "not_in"} onClick={() => selectFilter("not_in")}>
              Not in yet {counts.notIn}
            </FilterChip>
          </div>
        </div>

        <div className="overflow-x-auto border-t border-line">
          <table className="w-full min-w-[860px] text-left text-sm leading-5">
            <thead>
              <tr className="border-b border-line text-ink-tertiary [&>th]:py-3.5 [&>th]:font-normal">
                <th className="pl-6">Name</th>
                <th>Agency</th>
                <th>Clock-in</th>
                <th>Clock-out</th>
                <th>Status</th>
                <th>Note</th>
                <th className="w-16 pr-6">
                  <span className="sr-only">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {pageRows.map((row) => (
                <TodayTableRow key={row.employee.id} row={row} />
              ))}
            </tbody>
          </table>
          {pageRows.length === 0 && (
            <p className="px-6 py-12 text-center text-sm text-ink-tertiary">
              {isLoading
                ? "Loading today's clock-ins…"
                : filter === "late"
                  ? "Nobody is late today."
                  : filter === "not_in"
                    ? "Everyone expected today has clocked in."
                    : search
                      ? `No one matches “${search.trim()}”.`
                      : "No clock-ins yet today."}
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
    </div>
  )
}

function statusOf(record: AttendanceRecord | null): { label: string; tone: Tone } {
  if (!record) return { label: "Not in yet", tone: "neutral" }
  if (record.clock_out_time) return { label: "Clocked out", tone: "neutral" }
  return record.status === "late" ? { label: "Late", tone: "warning" } : { label: "On time", tone: "success" }
}

function noteOf(row: TodayRow): string {
  if (!row.record) return "—"
  const offset = minutesOfDay(row.record.clock_in_time) - SHIFT_START_MINUTES
  if (row.record.status === "late") {
    if (row.streak >= 2) return `Late ${row.streak} days running`
    return `${offset} ${pluralize(offset, "minute")} late`
  }
  if (offset <= -60) return "Early start"
  if (offset < 0) return `${-offset} ${pluralize(-offset, "minute")} early`
  return "—"
}

function TodayTableRow({ row }: { row: TodayRow }) {
  const { employee, record } = row
  const status = statusOf(record)
  return (
    <tr className="border-b border-line last:border-0 [&>td]:py-3.5">
      <td className="max-w-[340px] pl-6">
        <PersonCell name={employee.name} detail={employee.emp_id} />
      </td>
      <td className="text-ink">{employee.agency?.name ?? "—"}</td>
      <td className="text-ink tabular-nums">{clockOf(record?.clock_in_time)}</td>
      <td className="text-ink-secondary tabular-nums">{clockOf(record?.clock_out_time)}</td>
      <td>
        <TonePill tone={status.tone}>{status.label}</TonePill>
      </td>
      <td className="text-ink-secondary">{noteOf(row)}</td>
      <td className="pr-6 text-right">
        <DropdownMenu>
          <DropdownMenuTrigger
            aria-label={`Actions for ${employee.name}`}
            className="inline-flex size-8 items-center justify-center rounded-full text-ink-tertiary transition-colors outline-none hover:bg-subtle hover:text-ink focus-visible:ring-3 focus-visible:ring-ring/40"
          >
            <MoreHorizontal className="size-5" aria-hidden="true" />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-48">
            <DropdownMenuItem render={<Link href={`/dashboard/attendance?person=${employee.id}`} />}>
              See their week
            </DropdownMenuItem>
            {employee.email && (
              <DropdownMenuItem render={<a href={`mailto:${employee.email}`} />}>Send an email</DropdownMenuItem>
            )}
          </DropdownMenuContent>
        </DropdownMenu>
      </td>
    </tr>
  )
}

function BigStat({ value, label }: { value: string; label: string }) {
  return (
    <div>
      <p className="text-[60px] leading-none font-light tracking-[-1.8px] text-ink tabular-nums">{value}</p>
      <p className="mt-1 text-sm leading-5 text-ink-secondary">{label}</p>
    </div>
  )
}

function ArrivalTimesCard({
  stats,
}: {
  stats: {
    points: { day: string; fullDay: string; isToday: boolean; average: number | null }[]
    clockIn: number | null
    clockOut: number | null
  }
}) {
  const values = stats.points.flatMap((p) => (p.average == null ? [] : [p.average]))
  const hasData = values.length > 0
  // Pad to the nearest ten minutes so the line never sits on the frame.
  const min = hasData ? Math.floor((Math.min(...values) - 5) / 10) * 10 : SHIFT_START_MINUTES - 20
  const max = hasData ? Math.ceil((Math.max(...values) + 5) / 10) * 10 : SHIFT_START_MINUTES
  const ticks = [min, Math.round((min + max) / 20) * 10, max]
  const today = stats.points.find((p) => p.isToday)

  return (
    <SectionCard className="p-6">
      <SectionHeader icon={Clock} title="Arrival times">
        <span className="rounded-full border border-line px-3.5 py-[7px] text-xs leading-4 font-semibold tracking-[0.2px] text-ink-secondary">
          This week
        </span>
      </SectionHeader>
      <p className="pt-4 text-sm leading-5 text-ink-secondary">When people clock in and out.</p>
      <div className="flex flex-col gap-6 pt-5 sm:flex-row sm:items-stretch">
        <div className="flex shrink-0 gap-8 sm:w-52 sm:flex-col sm:gap-3">
          <BigStat value={formatClock(stats.clockIn)} label="Average clock-in" />
          <BigStat value={formatClock(stats.clockOut)} label="Average clock-out" />
        </div>
        <div className="min-w-0 flex-1">
          {hasData ? (
            <ChartContainer config={chartConfig} className="aspect-auto h-[184px] w-full">
              <AreaChart data={stats.points} margin={{ top: 8, right: 14, bottom: 0, left: 0 }} accessibilityLayer>
                <defs>
                  <linearGradient id="arrival-fill" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="var(--hr-bg-brand)" stopOpacity={0.16} />
                    <stop offset="100%" stopColor="var(--hr-bg-brand)" stopOpacity={0} />
                  </linearGradient>
                </defs>
                <CartesianGrid vertical={false} stroke="var(--hr-border-default)" strokeDasharray="3 4" />
                <XAxis
                  dataKey="day"
                  tickLine={false}
                  axisLine={false}
                  tickMargin={10}
                  padding={{ left: 12, right: 12 }}
                  tick={{ fontSize: 13, fill: "var(--hr-text-tertiary)" }}
                />
                <YAxis
                  domain={[min, max]}
                  ticks={ticks}
                  tickFormatter={formatClock}
                  tickLine={false}
                  axisLine={false}
                  width={44}
                  tick={{ fontSize: 12, fill: "var(--hr-text-tertiary)" }}
                />
                {today && <ReferenceLine x={today.day} stroke="var(--hr-border-strong)" />}
                <ChartTooltip
                  cursor={{ stroke: "var(--hr-border-strong)" }}
                  content={({ active, payload }) => {
                    const point = payload?.[0]?.payload as (typeof stats.points)[number] | undefined
                    if (!active || !point || point.average == null) return null
                    return (
                      <div className="rounded-xl bg-inverse px-3 py-2 text-xs leading-4 tracking-[0.2px] shadow-[0_8px_20px_-6px_rgba(33,75,146,0.25)]">
                        <p className="text-white/60">{point.fullDay}</p>
                        <p className="font-semibold text-white">{formatClock(point.average)} average</p>
                      </div>
                    )
                  }}
                />
                <Area
                  dataKey="average"
                  type="monotone"
                  stroke="var(--hr-bg-brand)"
                  strokeWidth={2.5}
                  fill="url(#arrival-fill)"
                  dot={(props: { cx?: number; cy?: number; index?: number; payload?: { isToday: boolean; average: number | null } }) =>
                    props.payload?.isToday && props.payload.average != null && props.cx != null && props.cy != null ? (
                      <circle key={props.index} cx={props.cx} cy={props.cy} r={6} fill="#fff" stroke="var(--hr-bg-brand)" strokeWidth={3} />
                    ) : (
                      <g key={props.index} />
                    )
                  }
                  activeDot={{ r: 6, fill: "#fff", stroke: "var(--hr-bg-brand)", strokeWidth: 3 }}
                  isAnimationActive={false}
                />
              </AreaChart>
            </ChartContainer>
          ) : (
            <p className="flex h-[184px] items-center justify-center text-sm text-ink-tertiary">
              No clock-ins yet this week.
            </p>
          )}
        </div>
      </div>
    </SectionCard>
  )
}

function InTodayCard({
  counts,
  delta,
  previousLabel,
  isLoading,
}: {
  counts: { total: number; inToday: number; late: number; onTime: number; notIn: number }
  delta: number
  previousLabel: string
  isLoading: boolean
}) {
  const segments = [
    { label: "On time", value: counts.onTime, className: "bg-brand" },
    { label: "Late", value: counts.late, className: "bg-warning-solid" },
    { label: "Not in", value: counts.notIn, className: "bg-[var(--hr-bg-muted)]" },
  ]
  return (
    <SectionCard className="flex flex-col p-6">
      <SectionHeader icon={UsersRound} title="In today" />
      <p className="pt-4 text-sm leading-5 text-ink-secondary">Clocked in so far.</p>
      <p className="flex items-baseline gap-2 pt-7">
        <span className="text-[72px] leading-none font-light tracking-[-2.16px] text-ink tabular-nums">
          {isLoading ? "–" : counts.inToday}
        </span>
        <span className="text-base leading-6 text-ink-tertiary">of {counts.total}</span>
      </p>
      <div className="pt-3.5">
        <span className="inline-flex rounded-full bg-inverse px-2.5 py-[5px] text-xs leading-4 font-semibold tracking-[0.2px] text-white">
          {delta === 0 ? "Same as" : `${delta > 0 ? "+" : "−"}${Math.abs(delta)} vs`} {previousLabel}
        </span>
      </div>
      <div className="mt-auto pt-4">
        <div className="flex h-2 gap-[3px]" role="img" aria-label={segments.map((s) => `${s.label} ${s.value}`).join(", ")}>
          {segments
            .filter((s) => s.value > 0)
            .map((s) => (
              <span key={s.label} className={`h-full min-w-2 rounded ${s.className}`} style={{ flexGrow: s.value }} />
            ))}
          {counts.total === 0 && <span className="h-full flex-1 rounded bg-[var(--hr-bg-muted)]" />}
        </div>
        <ul className="flex flex-wrap gap-x-4 gap-y-1 pt-3.5 text-[13px] leading-[18px] tracking-[0.1px] text-ink-secondary">
          {segments.map((s) => (
            <li key={s.label} className="flex items-center gap-1">
              <span className={`size-2 rounded-full ${s.className}`} />
              {s.label}
            </li>
          ))}
        </ul>
      </div>
    </SectionCard>
  )
}

/** The busiest ten-minute window among today's late clock-ins, if there is a clear one. */
function lateWindow(rows: TodayRow[]): string | null {
  const minutes = rows.flatMap((r) => (r.record?.status === "late" ? [minutesOfDay(r.record.clock_in_time)] : []))
  if (minutes.length < 2) return null
  const bins = new Map<number, number>()
  for (const m of minutes) bins.set(Math.floor(m / 10) * 10, (bins.get(Math.floor(m / 10) * 10) ?? 0) + 1)
  const [start, count] = [...bins.entries()].sort((a, b) => b[1] - a[1] || a[0] - b[0])[0]
  if (count < 2) return null
  return `Most late arrivals land between ${formatClock(start)} and ${formatClock(start + 10)}.`
}

function LateWatchCard({ rows, late, isLoading }: { rows: TodayRow[]; late: number; isLoading: boolean }) {
  const insight = useMemo(() => {
    if (late === 0) return "Nobody is late so far today."
    const parts: string[] = []
    const window = lateWindow(rows)
    if (window) parts.push(window)
    const longest = rows.filter((r) => r.streak >= 2).sort((a, b) => b.streak - a.streak)[0]
    if (longest) parts.push(`${longest.employee.name} has been late ${countWord(longest.streak)} days running.`)
    return parts.join(" ") || "No one is on a late streak this week."
  }, [rows, late])

  return (
    <SectionCard className="surface-ink flex flex-col border-transparent p-6 text-white shadow-[0_18px_40px_-14px_rgba(33,75,146,0.3)]">
      <h2 className="flex items-center gap-2.5 text-lg leading-[26px] font-semibold">
        <Timer className="size-[22px]" aria-hidden="true" />
        Late watch
      </h2>
      <p className="pt-8 text-[72px] leading-none font-light tracking-[-2.16px] tabular-nums">{isLoading ? "–" : late}</p>
      <p className="pt-1.5 text-base leading-6 text-white/85">late today</p>
      <p className="pt-2.5 text-sm leading-5 text-white/[0.78]">{isLoading ? "" : insight}</p>
    </SectionCard>
  )
}
