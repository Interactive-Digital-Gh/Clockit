"use client"

import { useMemo, useState } from "react"
import Link from "next/link"
import { format, isSameDay, startOfMonth, subDays } from "date-fns"
import { Bell, Clock, ListChecks, Timer, UsersRound } from "lucide-react"

import { PageHeader } from "@/components/ui/page-header"
import { SearchInput } from "@/components/ui/search-input"
import { buttonVariants } from "@/components/ui/button"
import { AgencyPill } from "@/components/agency-pill"
import { InitialsAvatar, SectionCard, SectionHeader, TonePill } from "@/components/ui/section-card"
import { useAttendanceRange, useEmployees } from "@/hooks/use-attendance"
import { useProfile } from "@/hooks/use-profile"
import {
  activeRoster,
  agencyOptions,
  dateKey,
  employeeDetail,
  isExpected,
  recordsByEmployee,
  workdaysBetween,
} from "@/lib/attendance-insights"
import { cn, pluralize } from "@/lib/utils"
import { EMPTY_PUBLIC_HOLIDAYS } from "@/lib/report-locations"
import type { AttendanceRecord, Employee, PublicHolidays } from "@/lib/types"

const POLL_MS = 60_000
/** An agency below this share of staff in gets the warning colour. */
const LOW_ATTENDANCE = 0.85

const percent = (value: number) => `${Math.round(value * 100)}%`

function greeting(now: Date): string {
  const hour = now.getHours()
  return hour < 12 ? "Good morning" : hour < 17 ? "Good afternoon" : "Good evening"
}

/** Share of the people expected on `day` who clocked in, or null when nobody was expected. */
function attendanceRate(roster: Employee[], byEmployee: Map<string, Map<string, AttendanceRecord>>, day: string, holidays: PublicHolidays) {
  let expected = 0
  let present = 0
  let clockedOut = 0
  let late = 0
  for (const employee of roster) {
    const record = byEmployee.get(employee.id)?.get(day)
    if (!record && !isExpected(employee, day, holidays)) continue
    expected += 1
    if (record) {
      present += 1
      if (record.clock_out_time) clockedOut += 1
      if (record.status === "late") late += 1
    }
  }
  return { expected, present, clockedOut, late, rate: expected > 0 ? present / expected : null }
}

export function OverviewView() {
  const [now] = useState(() => new Date())
  const todayKey = dateKey(now)
  const { profile } = useProfile()
  const holidays = profile?.public_holidays ?? EMPTY_PUBLIC_HOLIDAYS
  const [agencyFilter, setAgencyFilter] = useState("all")
  const [search, setSearch] = useState("")

  // The month so far for "most late", and at least two weeks back for trends.
  const monthStart = startOfMonth(now)
  const windowStart = monthStart < subDays(now, 14) ? monthStart : subDays(now, 14)

  const { employees, isLoading: employeesLoading, isError: employeesError } = useEmployees()
  const { records, isLoading: recordsLoading, isError: recordsError } = useAttendanceRange(dateKey(windowStart), todayKey, POLL_MS)
  const isLoading = employeesLoading || recordsLoading

  const agencies = useMemo(() => agencyOptions(employees), [employees])
  const roster = useMemo(() => {
    const all = activeRoster(employees)
    return agencyFilter === "all" ? all : all.filter((e) => e.agency?.id === agencyFilter)
  }, [employees, agencyFilter])
  const byEmployee = useMemo(() => recordsByEmployee(records), [records])
  const agencyLabel = agencyFilter === "all" ? "All agencies" : (agencies.find(([id]) => id === agencyFilter)?.[1] ?? "")

  const today = useMemo(() => attendanceRate(roster, byEmployee, todayKey, holidays), [roster, byEmployee, todayKey, holidays])
  const lastWeekSameDay = subDays(now, 7)
  const lastWeek = useMemo(
    () => attendanceRate(roster, byEmployee, dateKey(lastWeekSameDay), holidays),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [roster, byEmployee, todayKey, holidays]
  )
  const attendanceDelta =
    today.rate != null && lastWeek.rate != null && lastWeek.present > 0
      ? Math.round(today.rate * 100) - Math.round(lastWeek.rate * 100)
      : null

  // One row per agency (or the selected one), with how it usually does on earlier days.
  const agencyRows = useMemo(() => {
    const earlier = workdaysBetween(windowStart, subDays(now, 1)).map(dateKey)
    const shown = agencyFilter === "all" ? agencies : agencies.filter(([id]) => id === agencyFilter)
    return shown
      .map(([id, name]) => {
        const staff = roster.filter((e) => e.agency?.id === id)
        const day = attendanceRate(staff, byEmployee, todayKey, holidays)
        const history = earlier.flatMap((key) => {
          const past = attendanceRate(staff, byEmployee, key, holidays)
          // Days with no clock-ins at all are holidays or gaps in the data, not 0% days.
          return past.rate != null && past.present > 0 ? [past.rate] : []
        })
        const recentAverage = history.length ? history.reduce((sum, r) => sum + r, 0) / history.length : null
        return { id, name, ...day, recentAverage }
      })
      .filter((row) => row.expected > 0)
      .sort((a, b) => b.expected - a.expected)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [agencies, agencyFilter, roster, byEmployee, todayKey, holidays])

  // On-time share of clock-ins for each recent working day, oldest first.
  const onTimeTrend = useMemo(() => {
    const ids = new Set(roster.map((e) => e.id))
    return workdaysBetween(windowStart, now)
      .slice(-10)
      .flatMap((day) => {
        const key = dateKey(day)
        const dayRecords = records.filter((r) => r.date === key && ids.has(r.employee_id))
        if (dayRecords.length === 0) return []
        return [{ day, rate: dayRecords.filter((r) => r.status !== "late").length / dayRecords.length }]
      })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [roster, records, todayKey])
  const onTimeToday = onTimeTrend.find((p) => isSameDay(p.day, now))?.rate ?? null
  const onTimeBefore = [...onTimeTrend].reverse().find((p) => !isSameDay(p.day, now))?.rate ?? null
  const onTimeDelta = onTimeToday != null && onTimeBefore != null ? (onTimeToday - onTimeBefore) * 100 : null

  const mostLate = useMemo(() => {
    const monthKey = dateKey(monthStart)
    return roster
      .map((employee) => {
        let late = 0
        for (const [key, record] of byEmployee.get(employee.id) ?? []) {
          if (key >= monthKey && record.status === "late") late += 1
        }
        return { employee, late }
      })
      .filter((row) => row.late > 0)
      .sort((a, b) => b.late - a.late || a.employee.name.localeCompare(b.employee.name))
      .slice(0, 5)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [roster, byEmployee, todayKey])

  const q = search.trim().toLowerCase()
  const matches = q ? roster.filter((e) => e.name.toLowerCase().includes(q)).slice(0, 6) : []
  const firstName = profile?.full_name?.split(" ")[0]

  return (
    <div className="flex flex-col gap-4">
      <PageHeader
        title={firstName ? `${greeting(now)}, ${firstName}` : greeting(now)}
        description={`${format(now, "EEEE, d MMMM")} · ${agencies.length} ${pluralize(agencies.length, "agency", "agencies")}`}
        className="pb-1"
      >
        <AgencyPill value={agencyFilter} onChange={setAgencyFilter} agencies={agencies} />
        <div className="relative w-full flex-none sm:w-[280px]">
          <SearchInput
            inputId="overview-search"
            placeholder="Quick search"
            aria-label="Find a person"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          {q && (
            <ul className="absolute inset-x-0 top-full z-20 mt-2 overflow-hidden rounded-2xl border border-line bg-card py-1 shadow-[0_20px_48px_-12px_rgba(33,75,146,0.18)]">
              {matches.map((employee) => (
                <li key={employee.id}>
                  <Link
                    href={`/dashboard/attendance?person=${employee.id}`}
                    className="block px-4 py-2 outline-none hover:bg-canvas focus-visible:bg-canvas"
                  >
                    <span className="block truncate text-sm leading-5 font-medium text-ink">{employee.name}</span>
                    <span className="block truncate text-[13px] leading-[18px] text-ink-tertiary">
                      {employeeDetail(employee) || "No agency set"}
                    </span>
                  </Link>
                </li>
              ))}
              {matches.length === 0 && <li className="px-4 py-3 text-sm text-ink-tertiary">No one matches.</li>}
            </ul>
          )}
        </div>
      </PageHeader>

      <div className="grid gap-4 xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)_minmax(0,1fr)]">
        <SectionCard className="p-6">
          <SectionHeader icon={UsersRound} title="Attendance today" />
          <p className="pt-4 text-sm leading-5 text-ink-secondary">
            {agencyFilter === "all" ? "Share of staff in across all agencies." : `Share of staff in at ${agencyLabel}.`}
          </p>
          <div className="flex flex-col gap-6 pt-6 sm:flex-row">
            <div className="shrink-0 sm:w-[252px]">
              <p className="text-[72px] leading-none font-light tracking-[-2.16px] text-ink tabular-nums">
                {isLoading || today.rate == null ? "–" : percent(today.rate)}
              </p>
              <p className="pt-3 text-sm leading-5 text-ink-secondary">
                {today.present} of {today.expected} {pluralize(today.expected, "person", "people")}
              </p>
              {attendanceDelta != null && (
                <span className="mt-3 inline-flex rounded-full bg-inverse px-2.5 py-[5px] text-xs leading-4 font-semibold tracking-[0.2px] text-white">
                  {attendanceDelta === 0
                    ? "Same as"
                    : `${attendanceDelta > 0 ? "+" : "−"}${Math.abs(attendanceDelta)}% on`}{" "}
                  last {format(lastWeekSameDay, "EEEE")}
                </span>
              )}
            </div>
            <ul className="flex min-w-0 flex-1 flex-col gap-3.5">
              {agencyRows.slice(0, 5).map((row) => {
                const low = row.rate != null && row.rate < LOW_ATTENDANCE
                return (
                  <li key={row.id}>
                    <div className="flex items-baseline justify-between gap-3">
                      <span className="truncate text-[13px] leading-[18px] tracking-[0.1px] text-ink-secondary">{row.name}</span>
                      <span className={cn("text-xs leading-4 font-semibold tracking-[0.2px] tabular-nums", low ? "text-warning-text" : "text-ink")}>
                        {percent(row.rate ?? 0)}
                      </span>
                    </div>
                    <div className="mt-1 h-2 overflow-hidden rounded bg-subtle">
                      <div
                        className={cn("h-full rounded", low ? "bg-warning-solid" : "bg-brand")}
                        style={{ width: percent(row.rate ?? 0) }}
                      />
                    </div>
                  </li>
                )
              })}
              {agencyRows.length === 0 && (
                <li className="text-sm text-ink-tertiary">{isLoading ? "Loading…" : "No one is assigned to an agency yet."}</li>
              )}
            </ul>
          </div>
        </SectionCard>

        <SectionCard className="flex flex-col p-6">
          <SectionHeader icon={Clock} title="On-time rate" />
          <p className="pt-4 text-sm leading-5 text-ink-secondary">Clock-ins before shift start.</p>
          <div className="flex items-center gap-3 pt-6">
            <p className="text-[60px] leading-none font-light tracking-[-1.8px] text-ink tabular-nums">
              {onTimeToday == null ? "–" : percent(onTimeToday)}
            </p>
            {onTimeDelta != null && (
              <span className="inline-flex rounded-full bg-inverse px-2.5 py-[5px] text-xs leading-4 font-semibold tracking-[0.2px] text-white tabular-nums">
                {onTimeDelta >= 0.05 ? "+" : onTimeDelta <= -0.05 ? "−" : ""}
                {Math.abs(onTimeDelta).toFixed(1)}%
              </span>
            )}
          </div>
          <Sparkline values={onTimeTrend.map((p) => p.rate)} className="mt-auto pt-6" />
        </SectionCard>

        <AgencyAttendanceCard
          rows={agencyRows}
          agencySelected={agencyFilter !== "all"}
          isLoading={isLoading}
          isError={employeesError || recordsError}
        />
      </div>

      <div className="grid gap-4 xl:grid-cols-2">
        <ClockInStatusCard
          today={today}
          agencyLabel={agencyLabel}
          isLoading={isLoading}
          isError={employeesError || recordsError}
        />

        <SectionCard className="p-6">
          <SectionHeader icon={Timer} title="Most late this month">
            <span className="text-[13px] leading-[18px] tracking-[0.1px] text-ink-tertiary">{agencyLabel}</span>
          </SectionHeader>
          <ul className="pt-6">
            {mostLate.map(({ employee, late }) => (
              <li key={employee.id} className="border-t border-line">
                <Link
                  href={`/dashboard/attendance?person=${employee.id}`}
                  className="flex items-center gap-4 py-5 outline-none hover:bg-canvas focus-visible:bg-canvas"
                >
                  <InitialsAvatar name={employee.name} className="size-12" />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-base leading-6 font-medium text-ink">{employee.name}</p>
                    <p className="truncate text-[13px] leading-[18px] tracking-[0.1px] text-ink-tertiary">
                      {employeeDetail(employee) || "No agency set"}
                    </p>
                  </div>
                  <TonePill tone="warning">
                    {late} {pluralize(late, "time")}
                  </TonePill>
                </Link>
              </li>
            ))}
            {mostLate.length === 0 && (
              <li className="border-t border-line py-10 text-center text-sm text-ink-tertiary">
                {isLoading ? "Loading…" : "Nobody has been late this month."}
              </li>
            )}
          </ul>
        </SectionCard>
      </div>
    </div>
  )
}

function ClockInStatusCard({
  today,
  agencyLabel,
  isLoading,
  isError,
}: {
  today: Pick<ReturnType<typeof attendanceRate>, "expected" | "present" | "clockedOut">
  agencyLabel: string
  isLoading: boolean
  isError: boolean
}) {
  const statuses = [
    { label: "Clocked in now", count: today.present - today.clockedOut, color: "bg-brand" },
    { label: "Clocked out", count: today.clockedOut, color: "bg-brand-300" },
    { label: "Yet to clock in", count: today.expected - today.present, color: "bg-warning-solid" },
  ]

  return (
    <SectionCard className="flex flex-col p-6">
      <SectionHeader icon={ListChecks} title="Clock-in status">
        <Link href="/dashboard/attendance" className={buttonVariants({ variant: "outline" })}>
          View attendance
        </Link>
      </SectionHeader>
      <p className="pt-4 text-sm text-ink-secondary">Today · {agencyLabel}</p>
      {isLoading || isError ? (
        <p role="status" className="mt-6 flex flex-1 items-center justify-center border-t border-line py-10 text-center text-sm text-ink-tertiary">
          {isError ? "Clock-in status is temporarily unavailable." : "Loading clock-in status…"}
        </p>
      ) : (
        <>
          <dl className="mt-6 grid flex-1 auto-rows-fr gap-3">
            {statuses.map(({ label, count, color }) => (
              <div key={label} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-4 rounded-2xl border border-line px-4 py-3.5 sm:px-5">
                <dt className="text-sm leading-5 font-medium text-ink-secondary">
                  {label}
                  <span aria-hidden="true" className="mt-2 block h-2 overflow-hidden rounded-full bg-subtle">
                    <span
                      className={cn("block h-full rounded-full", color)}
                      style={{ width: today.expected > 0 ? `${(count / today.expected) * 100}%` : "0%" }}
                    />
                  </span>
                </dt>
                <dd className="min-w-[2ch] text-right text-4xl leading-none font-light text-ink tabular-nums sm:text-[42px]">
                  {count}
                </dd>
              </div>
            ))}
          </dl>
          {today.expected === 0 && (
            <p className="pt-4 text-sm text-ink-tertiary">No staff are expected to clock in today.</p>
          )}
        </>
      )}
    </SectionCard>
  )
}

/** Smoothed area line; the last point gets the ringed dot. */
function Sparkline({ values, className }: { values: number[]; className?: string }) {
  if (values.length < 2) {
    return (
      <p className={cn("text-[13px] leading-[18px] text-ink-tertiary", className)}>
        The trend appears after two working days of clock-ins.
      </p>
    )
  }
  const width = 288
  const height = 90
  const min = Math.min(...values)
  const span = Math.max(Math.max(...values) - min, 0.02)
  const points = values.map((value, i) => ({
    x: (i / (values.length - 1)) * width,
    // Keep the line in the top half so the fade has room below it.
    y: 8 + (1 - (value - min) / span) * (height / 2 - 8),
  }))
  const line = points
    .map((p, i) => {
      if (i === 0) return `M${p.x},${p.y}`
      const prev = points[i - 1]
      const mid = (prev.x + p.x) / 2
      return `C${mid},${prev.y} ${mid},${p.y} ${p.x},${p.y}`
    })
    .join(" ")
  const last = points[points.length - 1]

  return (
    <div className={className}>
      <div className="relative h-[90px]" role="img" aria-label="On-time rate over the last working days">
        <svg viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="none" className="absolute inset-0 size-full overflow-visible">
          <defs>
            <linearGradient id="on-time-fill" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="var(--hr-bg-brand)" stopOpacity="0.16" />
              <stop offset="100%" stopColor="var(--hr-bg-brand)" stopOpacity="0" />
            </linearGradient>
          </defs>
          <path d={`${line} L${width},${height} L0,${height} Z`} fill="url(#on-time-fill)" />
          <path d={line} fill="none" stroke="var(--hr-bg-brand)" strokeWidth="2.5" vectorEffect="non-scaling-stroke" />
        </svg>
        <span
          aria-hidden="true"
          className="absolute right-0 size-3 translate-x-1/2 -translate-y-1/2 rounded-full border-[3px] border-brand bg-card shadow-[0_0_0_5px_rgba(33,75,146,0.12)]"
          style={{ top: `${(last.y / height) * 100}%` }}
        />
      </div>
    </div>
  )
}

function AgencyAttendanceCard({
  rows,
  agencySelected,
  isLoading,
  isError,
}: {
  rows: (Pick<ReturnType<typeof attendanceRate>, "expected" | "present" | "late" | "rate"> & {
    name: string
    recentAverage: number | null
  })[]
  agencySelected: boolean
  isLoading: boolean
  isError: boolean
}) {
  const agency = rows.filter((row) => row.rate != null).sort((a, b) => (a.rate ?? 0) - (b.rate ?? 0))[0]

  return (
    <SectionCard className="surface-ink flex flex-col border-transparent p-6 text-white shadow-[0_18px_40px_-14px_rgba(33,75,146,0.3)]">
      <h2 className="flex items-center gap-2.5 text-lg leading-[26px] font-semibold">
        <Bell className="size-[22px] shrink-0" aria-hidden="true" />
        {agencySelected ? "Agency attendance" : "Lowest attendance"}
      </h2>
      {!isLoading && !isError && agency?.rate != null ? (
        <>
          <p className="pt-4 text-base leading-6 font-medium text-white/90">{agency.name}</p>
          <p className="pt-2 text-[60px] leading-none font-light tracking-[-1.8px] tabular-nums">{percent(agency.rate)}</p>
          <p className="pt-1.5 text-sm leading-5 text-white/85">
            {agency.present} of {agency.expected} staff clocked in today
          </p>
          <dl className="mt-auto space-y-2 pt-5 text-sm leading-5">
            {agency.recentAverage != null && (
              <div className="flex items-baseline justify-between gap-3 border-t border-white/20 pt-3">
                <dt className="text-white/85">Recent weekday average</dt>
                <dd className="font-semibold tabular-nums">{percent(agency.recentAverage)}</dd>
              </div>
            )}
            <div className={cn("flex items-baseline justify-between gap-3", agency.recentAverage == null && "border-t border-white/20 pt-3")}>
              <dt className="text-white/85">Late arrivals today</dt>
              <dd className="font-semibold tabular-nums">{agency.late}</dd>
            </div>
          </dl>
        </>
      ) : (
        <p role="status" className="pt-6 text-sm leading-5 text-white/85">
          {isError ? "Agency attendance is temporarily unavailable." : isLoading ? "Loading agency attendance…" : "No agency attendance to show today."}
        </p>
      )}
    </SectionCard>
  )
}
