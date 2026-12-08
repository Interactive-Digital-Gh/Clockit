"use client"

import { useEffect, useMemo, useState } from "react"
import Link from "next/link"
import { format, isSameDay, startOfMonth, subDays } from "date-fns"
import { Bell, Clock, Megaphone, Timer, UsersRound } from "lucide-react"

import { PageHeader } from "@/components/ui/page-header"
import { SearchInput } from "@/components/ui/search-input"
import { buttonVariants } from "@/components/ui/button"
import { AgencyPill } from "@/components/agency-pill"
import { InitialsAvatar, SectionCard, SectionHeader, TonePill } from "@/components/ui/section-card"
import { useAttendanceRange, useEmployees } from "@/hooks/use-attendance"
import { useProfile } from "@/hooks/use-profile"
import { api } from "@/lib/api"
import {
  activeRoster,
  agencyOptions,
  countWord,
  dateKey,
  employeeDetail,
  isExpected,
  recordsByEmployee,
  workdaysBetween,
} from "@/lib/attendance-insights"
import { cn, pluralize } from "@/lib/utils"
import type { AdminNotification, AttendanceRecord, Employee } from "@/lib/types"

const POLL_MS = 60_000
/** An agency below this share of staff in gets the warning colour. */
const LOW_ATTENDANCE = 0.85

const percent = (value: number) => `${Math.round(value * 100)}%`

function greeting(now: Date): string {
  const hour = now.getHours()
  return hour < 12 ? "Good morning" : hour < 17 ? "Good afternoon" : "Good evening"
}

/** Share of the people expected on `day` who clocked in, or null when nobody was expected. */
function attendanceRate(roster: Employee[], byEmployee: Map<string, Map<string, AttendanceRecord>>, day: string) {
  let expected = 0
  let present = 0
  let late = 0
  for (const employee of roster) {
    const record = byEmployee.get(employee.id)?.get(day)
    if (!record && !isExpected(employee, day)) continue
    expected += 1
    if (record) {
      present += 1
      if (record.status === "late") late += 1
    }
  }
  return { expected, present, late, rate: expected > 0 ? present / expected : null }
}

export function OverviewView() {
  const [now] = useState(() => new Date())
  const todayKey = dateKey(now)
  const { profile } = useProfile()
  const [agencyFilter, setAgencyFilter] = useState("all")
  const [search, setSearch] = useState("")

  // The month so far for "most late", and at least two weeks back for trends.
  const monthStart = startOfMonth(now)
  const windowStart = monthStart < subDays(now, 14) ? monthStart : subDays(now, 14)

  const { employees, isLoading: employeesLoading } = useEmployees()
  const { records, isLoading: recordsLoading } = useAttendanceRange(dateKey(windowStart), todayKey, POLL_MS)
  const isLoading = employeesLoading || recordsLoading

  const announcementsEnabled = profile?.announcements_enabled === true
  const [history, setHistory] = useState<AdminNotification[] | null>(null)
  const [historyError, setHistoryError] = useState(false)
  useEffect(() => {
    let cancelled = false
    api
      .announcementHistory()
      .then((data) => {
        if (!cancelled) setHistory(data)
      })
      .catch(() => { if (!cancelled) setHistoryError(true) })
    return () => {
      cancelled = true
    }
  }, [])

  const agencies = useMemo(() => agencyOptions(employees), [employees])
  const roster = useMemo(() => {
    const all = activeRoster(employees)
    return agencyFilter === "all" ? all : all.filter((e) => e.agency?.id === agencyFilter)
  }, [employees, agencyFilter])
  const byEmployee = useMemo(() => recordsByEmployee(records), [records])
  const agencyLabel = agencyFilter === "all" ? "All agencies" : (agencies.find(([id]) => id === agencyFilter)?.[1] ?? "")

  const today = useMemo(() => attendanceRate(roster, byEmployee, todayKey), [roster, byEmployee, todayKey])
  const lastWeekSameDay = subDays(now, 7)
  const lastWeek = useMemo(
    () => attendanceRate(roster, byEmployee, dateKey(lastWeekSameDay)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [roster, byEmployee, todayKey]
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
        const day = attendanceRate(staff, byEmployee, todayKey)
        const history = earlier.flatMap((key) => {
          const past = attendanceRate(staff, byEmployee, key)
          // Days with no clock-ins at all are holidays or gaps in the data, not 0% days.
          return past.rate != null && past.present > 0 ? [past.rate] : []
        })
        const usual = history.length ? history.reduce((sum, r) => sum + r, 0) / history.length : null
        return { id, name, ...day, usual }
      })
      .filter((row) => row.expected > 0)
      .sort((a, b) => b.expected - a.expected)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [agencies, agencyFilter, roster, byEmployee, todayKey])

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

        <NeedsAttentionCard rows={agencyRows} isLoading={isLoading} />
      </div>

      <div className="grid gap-4 xl:grid-cols-2">
        <SectionCard className="p-6">
          <SectionHeader icon={Megaphone} title="Announcements">
            {!announcementsEnabled && <TonePill tone="neutral">Coming soon</TonePill>}
            <Link href="/dashboard/notifications" className={buttonVariants({ variant: announcementsEnabled ? "default" : "outline" })}>
              {announcementsEnabled ? "New announcement" : "View preview"}
            </Link>
          </SectionHeader>
          <ul className="pt-6">
            {history?.slice(0, 4).map((item) => (
              <li key={item.id} className="flex items-center justify-between gap-4 border-t border-line py-5">
                <div className="min-w-0">
                  <p className="truncate text-base leading-6 font-medium text-ink">{item.title}</p>
                  <p className="truncate pt-0.5 text-[13px] leading-[18px] tracking-[0.1px] text-ink-tertiary">
                    All agencies · {announcementWhen(item, now)}
                  </p>
                </div>
                <AnnouncementStatus item={item} paused={!announcementsEnabled} />
              </li>
            ))}
            {!history?.length && (
              <li className="border-t border-line py-10 text-center text-sm text-ink-tertiary">
                {!announcementsEnabled ? "Staff announcements will be available with the Clockit mobile app."
                  : historyError ? "History is temporarily unavailable." : history ? "No announcements yet." : "Loading…"}
              </li>
            )}
          </ul>
        </SectionCard>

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

export function announcementWhen(item: AdminNotification, now: Date): string {
  const iso = item.sent_at ?? item.scheduled_for ?? item.created_at
  const date = new Date(iso)
  if (item.status === "scheduled") return `scheduled for ${format(date, "d MMM, HH:mm")}`
  if (isSameDay(date, now)) return "today"
  if (isSameDay(date, subDays(now, 1))) return "yesterday"
  return format(date, "d MMM")
}

export function AnnouncementStatus({ item, paused }: { item: AdminNotification; paused: boolean }) {
  if (item.status === "scheduled" && paused) return <TonePill tone="neutral">On hold</TonePill>
  if (item.status === "scheduled") return <TonePill tone="info">Scheduled</TonePill>
  if (item.status === "canceled") return <TonePill tone="neutral">Canceled</TonePill>
  return (
    <span className="shrink-0 text-xs leading-4 font-semibold tracking-[0.2px] text-ink-secondary tabular-nums">
      {item.recipient_count ?? 0} {pluralize(item.recipient_count ?? 0, "device")}
    </span>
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

function NeedsAttentionCard({
  rows,
  isLoading,
}: {
  rows: { id: string; name: string; rate: number | null; late: number; present: number; usual: number | null }[]
  isLoading: boolean
}) {
  // The agency furthest behind today.
  const worst = [...rows].filter((r) => r.rate != null).sort((a, b) => (a.rate ?? 0) - (b.rate ?? 0))[0]

  let detail = ""
  if (worst?.rate != null) {
    const parts: string[] = []
    if (worst.usual != null) {
      const gap = Math.round((worst.rate - worst.usual) * 100)
      parts.push(
        gap === 0
          ? "That is in line with its usual."
          : `That is ${Math.abs(gap)} ${pluralize(Math.abs(gap), "point")} ${gap < 0 ? "below" : "above"} its usual.`
      )
    }
    if (worst.late > 0) {
      const count = countWord(worst.late)
      parts.push(`${count[0].toUpperCase()}${count.slice(1)} ${worst.late === 1 ? "person is" : "people are"} late.`)
    } else if (worst.present > 0) {
      parts.push("Nobody there is late.")
    }
    detail = parts.join(" ")
  }

  return (
    <SectionCard className="surface-ink flex flex-col border-transparent p-6 text-white shadow-[0_18px_40px_-14px_rgba(33,75,146,0.3)]">
      <h2 className="flex items-center gap-2.5 text-lg leading-[26px] font-semibold">
        <Bell className="size-[22px]" aria-hidden="true" />
        Needs attention
      </h2>
      {worst?.rate != null ? (
        <>
          <p className="pt-8 text-[64px] leading-none font-light tracking-[-1.92px] tabular-nums">{percent(worst.rate)}</p>
          <p className="pt-2 text-base leading-6 text-white/85">in today at {worst.name}</p>
          <p className="pt-3 text-sm leading-5 text-white/[0.78]">{detail}</p>
        </>
      ) : (
        <p className="pt-8 text-sm leading-5 text-white/[0.78]">
          {isLoading ? "" : "Nothing to flag. Assign people to agencies to see how each one is doing."}
        </p>
      )}
    </SectionCard>
  )
}
