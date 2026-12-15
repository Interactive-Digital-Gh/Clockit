"use client"

import { useMemo, useState } from "react"
import {
  addDays,
  addMonths,
  eachDayOfInterval,
  endOfMonth,
  endOfWeek,
  format,
  isSameDay,
  isWeekend,
  startOfMonth,
  startOfWeek,
  subDays,
  subMonths,
} from "date-fns"
import { BarChart3, Check, Clock, Megaphone, UsersRound } from "lucide-react"
import { toast } from "sonner"

import { PageHeader } from "@/components/ui/page-header"
import { SearchInput } from "@/components/ui/search-input"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label as FieldLabel } from "@/components/ui/label"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog"
import {
  FilterChip,
  Pager,
  PeriodStepper,
  PersonCell,
  SectionCard,
  SectionHeader,
  TONE_CLASS,
  TonePill,
  type Tone,
} from "@/components/ui/section-card"
import { AgencyPill } from "@/components/agency-pill"
import { ExportMenu } from "@/components/export-menu"
import { RequireRole } from "@/components/require-role"
import { TrafficReports } from "@/components/traffic-reports"
import { useAttendanceRange, useEmployees } from "@/hooks/use-attendance"
import { api, ApiError } from "@/lib/api"
import {
  ARRIVAL_BANDS,
  activeRoster,
  agencyOptions,
  bandCounts,
  bandOf,
  dateKey,
  isExpected,
  rangeLabel,
  recordsByEmployee,
  recordsInAgency,
  type BandCounts,
} from "@/lib/attendance-insights"
import { cn } from "@/lib/utils"
import { useProfile } from "@/hooks/use-profile"
import { EMPTY_PUBLIC_HOLIDAYS } from "@/lib/report-locations"
import { VIEW_ALL_ROLES, type Employee, type PublicHolidays } from "@/lib/types"

type Timeframe = "week" | "month"
type View = "present" | "late" | "absent"

const PAGE_SIZE = 8

function periodRange(timeframe: Timeframe, anchor: Date): { start: Date; end: Date } {
  if (timeframe === "week") return { start: startOfWeek(anchor, { weekStartsOn: 1 }), end: endOfWeek(anchor, { weekStartsOn: 1 }) }
  return { start: startOfMonth(anchor), end: endOfMonth(anchor) }
}

/** Working days (Mon–Fri) in the range that have already happened — the only
 *  days an employee can meaningfully be "absent" on. */
function workingDaysElapsed(start: Date, end: Date, holidays: PublicHolidays): number {
  const today = new Date()
  if (start > today) return 0
  return eachDayOfInterval({ start, end: end < today ? end : today })
    .filter((day) => !isWeekend(day) && !holidays[dateKey(day)]).length
}

/** Weeks read Monday to Friday ("16 to 20 November"); months by name. */
function periodLabel(timeframe: Timeframe, start: Date, short = false): string {
  if (timeframe === "month") return format(start, short ? "MMM yyyy" : "MMMM yyyy")
  return rangeLabel(start, addDays(start, 4), short)
}

export default function ReportsPage() {
  return (
    <RequireRole allowed={VIEW_ALL_ROLES} allow={(profile) => !!profile.traffic_coverage}>
      {(profile) => {
        if (!VIEW_ALL_ROLES.includes(profile.role)) return <TrafficReports coverage={profile.traffic_coverage} />
        const holidays = profile.public_holidays ?? EMPTY_PUBLIC_HOLIDAYS
        if (profile.role !== "hr" && !profile.traffic_coverage) return <ReportsPageContent holidays={holidays} />
        return (
          <Tabs defaultValue="attendance" className="gap-4">
            <TabsList aria-label="Report type">
              <TabsTrigger value="attendance">Attendance</TabsTrigger>
              <TabsTrigger value="planning">Work planning</TabsTrigger>
            </TabsList>
            <TabsContent value="attendance"><ReportsPageContent holidays={holidays} /></TabsContent>
            <TabsContent value="planning"><TrafficReports coverage={profile.traffic_coverage} /></TabsContent>
          </Tabs>
        )
      }}
    </RequireRole>
  )
}

function EmailReportDialog({ start, end, periodLabel }: { start: Date; end: Date; periodLabel: string }) {
  const { profile } = useProfile()
  const [open, setOpen] = useState(false)
  const [to, setTo] = useState("")
  const [message, setMessage] = useState("")
  const [isSending, setIsSending] = useState(false)

  // Pre-fill with the signed-in user's own email when the dialog opens.
  const handleOpenChange = (next: boolean) => {
    setOpen(next)
    if (next && !to && profile?.email) setTo(profile.email)
  }

  const handleSend = async () => {
    setIsSending(true)
    try {
      const result = await api.emailReport({
        date_from: format(start, "yyyy-MM-dd"),
        date_to: format(end, "yyyy-MM-dd"),
        to: to || undefined,
        message: message.trim() || undefined,
      })
      toast.success(`Report sent to ${result.to}`)
      setOpen(false)
      setMessage("")
    } catch (error: unknown) {
      toast.error(error instanceof ApiError ? error.message : "Could not send the report")
    } finally {
      setIsSending(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogTrigger render={<Button variant="outline" size="lg" />}>
        <Megaphone className="size-[18px]" />
        Email to team
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Email this report</DialogTitle>
          <DialogDescription>
            Sends the attendance report for <b>{periodLabel}</b> — summary in the email, report
            attached as PDF and CSV.
          </DialogDescription>
        </DialogHeader>
        <div className="grid gap-4">
          <div className="grid gap-2">
            <FieldLabel htmlFor="report-email-to">Send to</FieldLabel>
            <Input
              id="report-email-to"
              type="email"
              placeholder="you@interactivedigital.com"
              value={to}
              onChange={(e) => setTo(e.target.value)}
            />
          </div>
          <div className="grid gap-2">
            <FieldLabel htmlFor="report-email-message">Message (optional)</FieldLabel>
            <textarea
              id="report-email-message"
              rows={3}
              maxLength={2000}
              placeholder="A short note to include at the top of the email…"
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              className="w-full min-w-0 resize-y rounded-lg border border-input bg-transparent px-2.5 py-2 text-base transition-colors outline-none placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 md:text-sm dark:bg-input/30"
            />
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => setOpen(false)} disabled={isSending}>
            Cancel
          </Button>
          <Button onClick={handleSend} disabled={isSending || !to}>
            {isSending ? "Sending…" : "Send"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

interface MemberRow {
  employee: Pick<Employee, "id" | "name"> & Partial<Pick<Employee, "agency">>
  bands: BandCounts
  lateTotal: number
  present: number
  absent: number
}

function ReportsPageContent({ holidays }: { holidays: PublicHolidays }) {
  const [timeframe, setTimeframe] = useState<Timeframe>("week")
  const [currentDate, setCurrentDate] = useState(() => new Date())
  const [isCalendarOpen, setIsCalendarOpen] = useState(false)
  const [view, setView] = useState<View>("present")
  const [search, setSearch] = useState("")
  const [page, setPage] = useState(1)

  const { start, end } = useMemo(() => periodRange(timeframe, currentDate), [timeframe, currentDate])
  const previous = useMemo(
    () => periodRange(timeframe, timeframe === "week" ? subDays(start, 7) : subMonths(start, 1)),
    [timeframe, start]
  )
  const isCurrentPeriod = isSameDay(start, periodRange(timeframe, new Date()).start)

  const [agencyFilter, setAgencyFilter] = useState("all")
  const { employees: allEmployees } = useEmployees()
  const { records: allRecords, isLoading } = useAttendanceRange(dateKey(start), dateKey(end))
  const { records: allPreviousRecords } = useAttendanceRange(dateKey(previous.start), dateKey(previous.end))

  const agencies = useMemo(() => agencyOptions(allEmployees), [allEmployees])
  const employees = useMemo(
    () => (agencyFilter === "all" ? allEmployees : allEmployees.filter((e) => e.agency?.id === agencyFilter)),
    [allEmployees, agencyFilter]
  )
  const records = useMemo(() => recordsInAgency(allRecords, allEmployees, agencyFilter), [allRecords, allEmployees, agencyFilter])
  const previousRecords = useMemo(
    () => recordsInAgency(allPreviousRecords, allEmployees, agencyFilter),
    [allPreviousRecords, allEmployees, agencyFilter]
  )
  const scope = agencyFilter === "all" ? "everyone" : (agencies.find(([id]) => id === agencyFilter)?.[1] ?? "everyone")

  const workingDays = useMemo(() => workingDaysElapsed(start, end, holidays), [start, end, holidays])
  const bands = useMemo(() => bandCounts(records), [records])
  const previousBands = useMemo(() => bandCounts(previousRecords), [previousRecords])

  const members = useMemo<MemberRow[]>(() => {
    const rows = new Map<string, MemberRow>()
    const employeePlans = new Map(employees.map((employee) => [employee.id, employee]))
    const byEmployee = recordsByEmployee(records)
    const startKey = dateKey(start)
    const endKey = dateKey(end)
    const todayKey = dateKey(new Date())
    const holidayDays = Object.keys(holidays).filter((day) => day >= startKey && day <= endKey && day <= todayKey)
    const blank = (employee: MemberRow["employee"]): MemberRow => ({ employee, bands: [0, 0, 0, 0], lateTotal: 0, present: 0, absent: 0 })
    for (const employee of activeRoster(employees)) rows.set(employee.id, blank(employee))
    for (const record of records) {
      let row = rows.get(record.employee_id)
      if (!row) {
        if (!record.employee) continue
        rows.set(record.employee_id, (row = blank(record.employee)))
      }
      row.bands[bandOf(record)] += 1
      row.present += 1
    }
    for (const row of rows.values()) {
      row.lateTotal = row.bands[1] + row.bands[2] + row.bands[3]
      const employee = employeePlans.get(row.employee.id)
      const holidayAdjustment = holidayDays.filter((day) =>
        (employee && isExpected(employee, day, holidays)) || byEmployee.get(row.employee.id)?.has(day)
      ).length
      row.absent = Math.max(workingDays + holidayAdjustment - row.present, 0)
    }
    return [...rows.values()].sort((a, b) => a.employee.name.localeCompare(b.employee.name))
  }, [employees, records, workingDays, start, end, holidays])

  const callouts = useMemo(
    () => ({
      earlyEveryDay: workingDays > 0 ? members.filter((m) => m.bands[0] >= workingDays).length : 0,
      lateEveryDay: workingDays > 0 ? members.filter((m) => m.lateTotal >= workingDays).length : 0,
      absentOnce: members.filter((m) => m.absent > 0).length,
    }),
    [members, workingDays]
  )

  const visible = useMemo(() => {
    const q = search.trim().toLowerCase()
    return members.filter((m) => {
      if (view === "late" && m.lateTotal < 2) return false
      if (view === "absent" && m.absent === 0) return false
      return !q || m.employee.name.toLowerCase().includes(q)
    })
  }, [members, view, search])
  const pageCount = Math.max(1, Math.ceil(visible.length / PAGE_SIZE))
  const currentPage = Math.min(page, pageCount)
  const pageRows = visible.slice((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE)

  const navigate = (direction: -1 | 1) => {
    setCurrentDate((prev) => (timeframe === "week" ? addDays(prev, 7 * direction) : addMonths(prev, direction)))
    setPage(1)
  }
  const selectView = (next: View) => {
    setView(next)
    setPage(1)
  }

  const label = periodLabel(timeframe, start)
  const unit = timeframe === "week" ? "week" : "month"
  const thisLabel = isCurrentPeriod ? `This ${unit}` : "This period"
  const lastLabel = isCurrentPeriod ? `Last ${unit}` : "Period before"

  return (
    <div className="flex flex-col gap-4">
      <PageHeader
        title={timeframe === "week" ? "Weekly report" : "Monthly report"}
        description={
          isCurrentPeriod
            ? `How ${scope} arrived this ${unit}, compared with last ${unit}`
            : `How ${scope} arrived in this ${unit}, compared with the one before`
        }
      >
        <AgencyPill
          value={agencyFilter}
          onChange={(value) => {
            setAgencyFilter(value)
            setPage(1)
          }}
          agencies={agencies}
        />
        <SearchInput
          inputId="reports-search"
          placeholder="Quick search"
          aria-label="Search team members by name"
          value={search}
          onChange={(e) => {
            setSearch(e.target.value)
            setPage(1)
          }}
          containerClassName="w-full flex-none sm:w-[280px]"
        />
      </PageHeader>

      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-3">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-3">
          <Tabs
            value={timeframe}
            onValueChange={(value) => {
              if (!value) return
              setTimeframe(value as Timeframe)
              setPage(1)
            }}
          >
            <TabsList>
              <TabsTrigger value="week">Week</TabsTrigger>
              <TabsTrigger value="month">Month</TabsTrigger>
            </TabsList>
          </Tabs>
          <PeriodStepper
            size="lg"
            className="w-[232px]"
            onPrevious={() => navigate(-1)}
            onNext={() => navigate(1)}
            nextDisabled={isCurrentPeriod}
            label={
              <Popover open={isCalendarOpen} onOpenChange={setIsCalendarOpen}>
                <PopoverTrigger className="rounded-md px-1 outline-none hover:underline focus-visible:ring-3 focus-visible:ring-ring/40">
                  {label}
                </PopoverTrigger>
                <PopoverContent className="w-[420px] max-w-[calc(100vw-2rem)] rounded-3xl border-line p-0 shadow-[0_20px_48px_-12px_rgba(33,75,146,0.18)]" align="start" sideOffset={12}>
                  <PeriodPicker
                    timeframe={timeframe}
                    start={start}
                    onSelect={(nextTimeframe, date) => {
                      setTimeframe(nextTimeframe)
                      setCurrentDate(date)
                      setPage(1)
                      setIsCalendarOpen(false)
                    }}
                  />
                </PopoverContent>
              </Popover>
            }
          />
          <p className="text-sm leading-5 text-ink-secondary">Compared with {periodLabel(timeframe, previous.start)}</p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <EmailReportDialog start={start} end={end} periodLabel={label} />
          <ExportMenu
            holidays={holidays}
            employees={employees}
            records={records}
            dateRange={{ start, end }}
            filenamePrefix="attendance_analytics"
            variant="default"
            size="lg"
          />
        </div>
      </div>

      <div className="grid gap-4 xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <ArrivalBandsCard
          bands={bands}
          previousBands={previousBands}
          thisLabel={thisLabel}
          lastLabel={lastLabel}
          thisRange={periodLabel(timeframe, start, true)}
          lastRange={periodLabel(timeframe, previous.start, true)}
        />
        <PeriodComparisonCard
          title={timeframe === "week" ? "Week on week" : "Month on month"}
          bands={bands}
          previousBands={previousBands}
          thisRange={periodLabel(timeframe, start, true)}
          lastRange={periodLabel(timeframe, previous.start, true)}
        />
      </div>

      <SectionCard>
        <div className="px-6 pt-6">
          <SectionHeader icon={UsersRound} title="Team members">
            <Callout tone="success" count={callouts.earlyEveryDay} label="Early every day" />
            <Callout tone="warning" count={callouts.lateEveryDay} label="Late every day" />
            <Callout tone="neutral" count={callouts.absentOnce} label="Absent at least once" />
          </SectionHeader>
          <div className="flex flex-wrap gap-2 pt-4 pb-4">
            <FilterChip active={view === "present"} onClick={() => selectView("present")}>
              Days present
            </FilterChip>
            <FilterChip active={view === "late"} onClick={() => selectView("late")}>
              Late 2 or more days
            </FilterChip>
            <FilterChip active={view === "absent"} onClick={() => selectView("absent")}>
              Absent
            </FilterChip>
          </div>
        </div>

        <div className="overflow-x-auto border-t border-line">
          <table className="w-full min-w-[920px] text-left text-sm leading-5">
            <thead>
              <tr className="border-b border-line text-ink-tertiary [&>th]:py-3.5 [&>th]:font-normal">
                <th className="pl-6">Team member</th>
                {ARRIVAL_BANDS.map((band) => (
                  <th key={band.key} title={band.range} className="w-[110px]">
                    {band.label}
                  </th>
                ))}
                <th className="w-[140px]">Late total</th>
                <th className="w-[140px]">Present</th>
                <th className="w-[140px] pr-6">Absent</th>
              </tr>
            </thead>
            <tbody>
              {pageRows.map((row) => (
                <tr key={row.employee.id} className="border-b border-line last:border-0 [&>td]:py-3">
                  <td className="max-w-[360px] pl-6">
                    <PersonCell name={row.employee.name} detail={row.employee.agency?.name} avatarClassName="size-10" />
                  </td>
                  {ARRIVAL_BANDS.map((band, i) => (
                    <td key={band.key}>
                      <span
                        className={cn(
                          "inline-flex h-[30px] w-8 items-center justify-center rounded-[10px] font-medium tabular-nums",
                          row.bands[i] > 0 ? cn(TONE_CLASS[band.tone], "text-ink") : "text-ink-tertiary"
                        )}
                      >
                        {row.bands[i]}
                      </span>
                    </td>
                  ))}
                  <td className={cn("pl-4 font-medium tabular-nums", row.lateTotal >= 2 ? "text-warning-text" : "text-ink")}>
                    {row.lateTotal}
                  </td>
                  <td className="text-ink tabular-nums">
                    {row.present} of {Math.max(workingDays, row.present)}
                  </td>
                  <td className={cn("pr-6 pl-2.5 tabular-nums", row.absent > 0 ? "text-ink" : "text-ink-tertiary")}>
                    {row.absent}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {pageRows.length === 0 && (
            <p className="px-6 py-12 text-center text-sm text-ink-tertiary">
              {isLoading
                ? "Loading the report…"
                : view === "late"
                  ? "No one was late on two or more days in this period."
                  : view === "absent"
                    ? "No one was absent in this period."
                    : "No team members match your search."}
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

/** Recent weeks as a list, then the months of this year. */
function PeriodPicker({
  timeframe,
  start,
  onSelect,
}: {
  timeframe: Timeframe
  start: Date
  onSelect: (timeframe: Timeframe, date: Date) => void
}) {
  const today = new Date()
  const weeks = [0, 1, 2, 3].map((ago) => ({
    start: startOfWeek(subDays(today, ago * 7), { weekStartsOn: 1 }),
    label: ago === 0 ? "This week" : ago === 1 ? "Last week" : `${ago} weeks ago`,
  }))
  const months = Array.from({ length: 12 }, (_, month) => new Date(today.getFullYear(), month, 1))

  return (
    <div className="p-3">
      <p className="px-3 pt-2 pb-3 font-heading text-lg leading-[26px] font-semibold text-ink">Choose a period</p>
      <ul>
        {weeks.map((week) => {
          const selected = timeframe === "week" && isSameDay(week.start, start)
          return (
            <li key={week.label}>
              <button
                type="button"
                aria-pressed={selected}
                onClick={() => onSelect("week", week.start)}
                className={cn(
                  "flex w-full items-center justify-between rounded-[14px] px-3 py-2 text-left outline-none transition-colors hover:bg-canvas focus-visible:ring-3 focus-visible:ring-ring/40",
                  selected && "bg-brand-subtle hover:bg-brand-subtle"
                )}
              >
                <span>
                  <span className="block text-sm leading-5 font-medium text-ink">{week.label}</span>
                  <span className="block text-[13px] leading-[18px] tracking-[0.1px] text-ink-tertiary">
                    {periodLabel("week", week.start)}
                  </span>
                </span>
                {selected && <Check className="size-5 text-brand" aria-hidden="true" />}
              </button>
            </li>
          )
        })}
      </ul>
      <div className="mx-3 mt-2 border-t border-line pt-4 pb-3">
        <p className="text-xs leading-4 font-semibold tracking-[0.2px] text-ink-secondary">Or pick a month</p>
        <div className="grid grid-cols-6 gap-1.5 pt-3">
          {months.map((month) => {
            const selected = timeframe === "month" && isSameDay(month, start)
            return (
              <button
                key={month.getMonth()}
                type="button"
                aria-pressed={selected}
                aria-label={format(month, "MMMM yyyy")}
                disabled={month > today}
                onClick={() => onSelect("month", month)}
                className={cn(
                  "h-[38px] rounded-xl border border-line text-xs leading-4 font-semibold tracking-[0.2px] text-ink outline-none transition-colors hover:border-line-strong focus-visible:ring-3 focus-visible:ring-ring/40 disabled:pointer-events-none disabled:text-ink-tertiary disabled:opacity-50",
                  selected ? "border-brand bg-brand-subtle" : "bg-card"
                )}
              >
                {format(month, "MMM")}
              </button>
            )
          })}
        </div>
      </div>
    </div>
  )
}

function Callout({ tone, count, label }: { tone: Tone; count: number; label: string }) {
  return (
    <p className={cn("flex items-center gap-2 rounded-[14px] px-3.5 py-2", TONE_CLASS[tone])}>
      <span className="text-[22px] leading-7 font-light text-ink tabular-nums">{count}</span>
      <span className="text-[13px] leading-[18px] font-normal tracking-[0.1px] text-ink-secondary">{label}</span>
    </p>
  )
}

const share = (count: number, total: number) => (total > 0 ? Math.round((count / total) * 100) : 0)

/** Ring of the four arrival bands with the early share in the middle. */
function BandDonut({ bands, title, range }: { bands: BandCounts; title: string; range: string }) {
  const total = bands.reduce((sum, n) => sum + n, 0)
  const radius = 65
  const circumference = 2 * Math.PI * radius
  const gap = 3
  let offset = 0
  return (
    <figure className="flex flex-col items-center">
      <div className="relative size-[156px]">
        <svg viewBox="0 0 156 156" className="size-full -rotate-90" role="img" aria-label={`${title}: ${ARRIVAL_BANDS.map((b, i) => `${b.label} ${share(bands[i], total)}%`).join(", ")}`}>
          <circle cx="78" cy="78" r={radius} fill="none" stroke="var(--hr-bg-subtle)" strokeWidth="26" />
          {total > 0 &&
            ARRIVAL_BANDS.map((band, i) => {
              const length = (bands[i] / total) * circumference
              const dash = Math.max(length - (bands[i] === total ? 0 : gap), 0)
              const segment = (
                <circle
                  key={band.key}
                  cx="78"
                  cy="78"
                  r={radius}
                  fill="none"
                  stroke={band.color}
                  strokeWidth="26"
                  strokeDasharray={`${dash} ${circumference - dash}`}
                  strokeDashoffset={-offset}
                />
              )
              offset += length
              return bands[i] > 0 ? segment : null
            })}
        </svg>
        <div className="absolute inset-0 flex flex-col items-center justify-center">
          <span className="text-[34px] leading-none font-light tracking-[-1.02px] text-ink tabular-nums">
            {total > 0 ? `${share(bands[0], total)}%` : "—"}
          </span>
          <span className="pt-0.5 text-[13px] leading-[18px] tracking-[0.1px] text-ink-tertiary">early</span>
        </div>
      </div>
      <figcaption className="pt-4 text-center">
        <span className="block text-sm leading-5 font-medium text-ink">{title}</span>
        <span className="block text-[13px] leading-[18px] tracking-[0.1px] text-ink-tertiary">{range}</span>
      </figcaption>
    </figure>
  )
}

function changeTone(bandIndex: number, change: number): Tone {
  if (change === 0) return "neutral"
  // More early arrivals is good news; more of any late band is not.
  return (bandIndex === 0) === change > 0 ? "success" : "warning"
}

function ArrivalBandsCard({
  bands,
  previousBands,
  thisLabel,
  lastLabel,
  thisRange,
  lastRange,
}: {
  bands: BandCounts
  previousBands: BandCounts
  thisLabel: string
  lastLabel: string
  thisRange: string
  lastRange: string
}) {
  const total = bands.reduce((sum, n) => sum + n, 0)
  const previousTotal = previousBands.reduce((sum, n) => sum + n, 0)
  return (
    <SectionCard className="p-6">
      <SectionHeader icon={Clock} title="Arrival times" />
      <p className="pt-4 text-sm leading-5 text-ink-secondary">Share of clock-ins in each time band</p>
      <div className="flex flex-col gap-8 pt-6 lg:flex-row lg:items-start">
        <div className="flex shrink-0 justify-around gap-8 lg:justify-start lg:gap-[50px] lg:px-[22px] lg:pt-1">
          <BandDonut bands={bands} title={thisLabel} range={thisRange} />
          <BandDonut bands={previousBands} title={lastLabel} range={lastRange} />
        </div>
        <table className="w-full min-w-0 flex-1 text-left">
          <thead>
            <tr className="border-b border-line text-[13px] leading-[18px] tracking-[0.1px] text-ink-tertiary [&>th]:pb-2.5 [&>th]:font-normal">
              <th>Time band</th>
              <th>{thisLabel}</th>
              <th className="text-right">Change</th>
            </tr>
          </thead>
          <tbody>
            {ARRIVAL_BANDS.map((band, i) => {
              const now = share(bands[i], total)
              const change = now - share(previousBands[i], previousTotal)
              return (
                <tr key={band.key} className="border-b border-line last:border-0 [&>td]:py-[7px]">
                  <td>
                    <span className="flex items-center gap-2">
                      <span className="size-2.5 shrink-0 rounded-full" style={{ background: band.color }} />
                      <span>
                        <span className="block text-sm leading-5 font-medium text-ink">{band.label}</span>
                        <span className="block text-[13px] leading-[18px] tracking-[0.1px] text-ink-tertiary">{band.range}</span>
                      </span>
                    </span>
                  </td>
                  <td className="text-base leading-6 font-medium text-ink tabular-nums">{total > 0 ? `${now}%` : "—"}</td>
                  <td className="text-right">
                    {total > 0 && previousTotal > 0 ? (
                      <TonePill tone={changeTone(i, change)} className="px-2.5 py-1 tabular-nums">
                        {change > 0 ? "+" : change < 0 ? "−" : ""}
                        {Math.abs(change)}%
                      </TonePill>
                    ) : (
                      <span className="text-ink-tertiary">—</span>
                    )}
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
    </SectionCard>
  )
}

function PeriodComparisonCard({
  title,
  bands,
  previousBands,
  thisRange,
  lastRange,
}: {
  title: string
  bands: BandCounts
  previousBands: BandCounts
  thisRange: string
  lastRange: string
}) {
  const max = Math.max(...bands, ...previousBands, 1)
  const height = (value: number) => `${Math.max((value / max) * 132, value > 0 ? 4 : 0)}px`
  return (
    <SectionCard className="p-6">
      <SectionHeader icon={BarChart3} title={title} />
      <p className="pt-4 text-sm leading-5 text-ink-secondary">Number of clock-ins in each band</p>
      <ul className="flex flex-wrap gap-x-6 gap-y-1 pt-4 text-[13px] leading-[18px] tracking-[0.1px] text-ink-secondary">
        <li className="flex items-center gap-1.5">
          <span className="size-2.5 rounded-[3px] bg-brand" />
          {thisRange}
        </li>
        <li className="flex items-center gap-1.5">
          <span className="size-2.5 rounded-[3px] bg-brand-200" />
          {lastRange}
        </li>
      </ul>
      <div className="relative mt-6 h-40">
        <div aria-hidden="true" className="absolute inset-0 flex flex-col justify-between">
          {[0, 1, 2].map((line) => (
            <span key={line} className="border-t border-dashed border-line" />
          ))}
        </div>
        <div className="relative grid h-full grid-cols-4 items-end">
          {ARRIVAL_BANDS.map((band, i) => (
            <div key={band.key} className="flex items-end justify-center gap-1.5">
              {[
                { value: bands[i], bar: "bg-brand", text: "text-ink" },
                { value: previousBands[i], bar: "bg-brand-200", text: "text-ink-tertiary" },
              ].map((series, j) => (
                <div key={j} className="flex w-[30px] flex-col items-center gap-1">
                  <span className={cn("text-xs leading-4 font-semibold tracking-[0.2px] tabular-nums", series.text)}>
                    {series.value}
                  </span>
                  <span className={cn("w-full rounded-t-lg rounded-b-[3px]", series.bar)} style={{ height: height(series.value) }} />
                </div>
              ))}
            </div>
          ))}
        </div>
      </div>
      <div className="grid grid-cols-4 pt-3 text-center text-sm leading-5 font-medium text-ink">
        {ARRIVAL_BANDS.map((band) => (
          <span key={band.key}>{band.label}</span>
        ))}
      </div>
    </SectionCard>
  )
}
