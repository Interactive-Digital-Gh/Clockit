"use client"

import { useId, useState } from "react"
import Link from "next/link"
import { toast } from "sonner"
import { Calendar, Check, Home, MapPin, MoreHorizontal, RefreshCw } from "lucide-react"
import { format, parseISO, subDays } from "date-fns"

import { ExportOptions } from "@/components/export-menu"
import { RequireRole } from "@/components/require-role"
import { TrafficDateControl } from "@/components/traffic-date-control"
import { TrafficHandover } from "@/components/traffic-handover"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { PageHeader } from "@/components/ui/page-header"
import { SearchInput } from "@/components/ui/search-input"
import { FilterChip, InitialsAvatar, Pager, PersonCell, SectionCard, SectionHeader, TonePill } from "@/components/ui/section-card"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { useTrafficDays } from "@/hooks/use-traffic"
import { api } from "@/lib/api"
import { clockOf, dateKey, workWeek } from "@/lib/attendance-insights"
import { isLate, planKind } from "@/lib/traffic-plan"
import { downloadTrafficReport, initialTrafficReportRange } from "@/lib/traffic-reports"
import { cn, formatDate } from "@/lib/utils"
import type { StaffLocation, TrafficCoverage, TrafficEmployee } from "@/lib/types"

const locationLabels: Record<StaffLocation, string> = {
  office: "Office",
  home: "Working from home",
  off_site: "Offsite work",
  client_program: "Client program",
  off: "Off duty",
}

const PAGE_SIZE = 8
const people = (n: number) => `${n} ${n === 1 ? "person" : "people"}`

type StatusFilter = "all" | "in" | "pending" | "late"

export default function WorkPlanningPage() {
  return (
    <RequireRole allowed={["hr"]} allow={(profile) => !!profile.traffic_coverage}>
      {(profile) => <WorkPlanningPageContent coverage={profile.traffic_coverage} canDelegate={profile.role === "hr"} />}
    </RequireRole>
  )
}

function WorkPlanningPageContent({ coverage, canDelegate }: { coverage?: TrafficCoverage | null; canDelegate: boolean }) {
  const [date, setDate] = useState(() => coverage ? parseISO(new Date().toISOString().slice(0, 10)) : new Date())
  const [search, setSearch] = useState("")
  const [filter, setFilter] = useState<StatusFilter>("all")
  const [everyone, setEveryone] = useState(false)
  const [page, setPage] = useState(1)

  const day = format(date, "yyyy-MM-dd")
  const isToday = day === dateKey(new Date())
  const week = workWeek(date)
  const weekKeys = week.map((d) => format(d, "yyyy-MM-dd"))
  const lastWeekKey = format(subDays(date, 7), "yyyy-MM-dd")
  const { byDay, loading, reload } = useTrafficDays([...new Set([...weekKeys, day, lastWeekKey])])

  const employees = byDay[day] ?? []
  const failed = !loading && byDay[day] === null
  const home = employees.filter((row) => planKind(row) === "home")
  const homeCount = (key: string) => byDay[key]?.filter((row) => planKind(row) === "home").length ?? null
  const weekCounts = weekKeys.map(homeCount)
  const peak = Math.max(0, ...weekCounts.map((n) => n ?? 0))
  const busiest = peak > 0 ? week[weekCounts.indexOf(peak)] : null
  const lastWeekCount = homeCount(lastWeekKey)
  const weekday = format(date, "EEEE")

  const homeLate = home.filter(isLate).length
  const homeOnTime = home.filter((row) => row.clock_in).length - homeLate
  const homePending = home.length - homeOnTime - homeLate

  const officePlanned = employees.filter((row) => planKind(row) === "office").length
  const onSite = employees.filter((row) => row.clock_in && row.location !== "Remote / unverified").length

  const homeDays = new Map<string, string[]>()
  weekKeys.forEach((key, index) => {
    for (const row of byDay[key] ?? []) {
      if (planKind(row) !== "home") continue
      homeDays.set(row.id, [...(homeDays.get(row.id) ?? []), format(week[index], "EEE")])
    }
  })

  const query = search.trim().toLowerCase()
  const scope = (everyone ? employees : home).filter((row) => row.name.toLowerCase().includes(query))
  const counts = {
    all: scope.length,
    in: scope.filter((row) => row.clock_in).length,
    pending: scope.filter((row) => !row.clock_in).length,
    late: scope.filter(isLate).length,
  }
  const rows = scope.filter((row) =>
    filter === "in" ? !!row.clock_in : filter === "pending" ? !row.clock_in : filter === "late" ? isLate(row) : true
  )
  const visible = rows.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE)
  const chips: [StatusFilter, string][] = [["all", "All"], ["in", "Clocked in"], ["pending", "Not yet"], ["late", "Late"]]
  const suffix = isToday ? " today" : ""

  let comparison: string | null = null
  if (!loading && lastWeekCount !== null) {
    const diff = home.length - lastWeekCount
    comparison = diff === 0 ? `Same as last ${weekday}` : `${Math.abs(diff)} ${diff > 0 ? "more" : "fewer"} than last ${weekday}`
  }

  return (
    <div className="flex flex-col gap-4">
      <PageHeader
        title={isToday ? "Today at Interactive Digital" : format(date, "EEEE, d MMMM")}
        description={isToday ? format(date, "EEEE, d MMMM") : "Interactive Digital · planned and recorded work locations"}
      >
        <TrafficDateControl label="Attendance date" date={date} coverage={coverage} onChange={(next) => {
          setDate(next)
          setPage(1)
        }} />
        {canDelegate && <TrafficHandover />}
        <TrafficReportExport coverage={coverage} />
      </PageHeader>
      {coverage && (
        <p className="text-sm leading-5 text-ink-secondary">
          You’re covering work planning from {formatDate(coverage.start_date)} to {formatDate(coverage.end_date)}.
        </p>
      )}

      <div className="grid items-stretch gap-4 xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)_minmax(0,1fr)]">
        <SectionCard className="p-6">
          <SectionHeader icon={Home} title={`Working from home${suffix}`} />
          <div className="mt-8 grid gap-6 sm:grid-cols-2">
            <div>
              <p className="flex items-end gap-3">
                <span className="text-[72px] leading-none font-light tracking-[-2.16px] text-ink">{loading ? "–" : home.length}</span>
                <span className="pb-1.5 text-base leading-6 text-ink-tertiary">of {people(employees.length)}</span>
              </p>
              {comparison && (
                <span className="mt-5 inline-flex rounded-full bg-inverse px-2.5 py-[5px] text-xs leading-4 font-semibold tracking-[0.2px] text-white">
                  {comparison}
                </span>
              )}
              <div className="mt-6 flex h-10 items-center">
                {home.slice(0, 6).map((row) => (
                  <InitialsAvatar key={row.id} name={row.name} className="-mr-2.5 size-10 ring-2 ring-card" />
                ))}
                {home.length > 6 && (
                  <span className="flex size-10 items-center justify-center rounded-full bg-inverse text-xs leading-4 font-semibold tracking-[0.2px] text-white ring-2 ring-card">
                    +{home.length - 6}
                  </span>
                )}
              </div>
            </div>
            <div className="flex flex-col">
              <p className="text-sm leading-5 text-ink-secondary">
                {loading ? " " : busiest
                  ? `Busiest home day this week is ${format(busiest, "EEEE")}, with ${people(peak)}.`
                  : "No home days are planned this week."}
              </p>
              <div className="mt-auto flex items-end justify-between gap-3 pt-4" role="img" aria-label="People working from home each day this week">
                {week.map((d, index) => {
                  const count = weekCounts[index]
                  const current = weekKeys[index] === day
                  return (
                    <div key={weekKeys[index]} className="flex w-9 flex-col items-center gap-1.5">
                      <span className={cn("text-xs leading-4 font-semibold tracking-[0.2px]", current ? "text-ink" : "text-ink-tertiary")}>
                        {count ?? "–"}
                      </span>
                      <div
                        className={cn("w-full rounded-t-[10px] rounded-b-[4px]", current ? "bg-brand" : "bg-brand-300")}
                        style={{ height: Math.max(4, peak ? ((count ?? 0) / peak) * 120 : 4) }}
                      />
                      <span className={cn("text-xs leading-4 tracking-[0.2px]", current ? "text-ink" : "text-ink-tertiary")}>
                        {format(d, "EEE")}
                      </span>
                    </div>
                  )
                })}
              </div>
            </div>
          </div>
        </SectionCard>

        <SectionCard className="p-6">
          <SectionHeader icon={Check} title="Clocked in from home" />
          <p className="mt-4 text-sm leading-5 text-ink-secondary">Of the people on {isToday ? "today’s" : "this day’s"} home-day schedule.</p>
          <div className="mt-10 flex items-center gap-6">
            <HomeDonut onTime={homeOnTime} late={homeLate} total={home.length} />
            <dl className="flex min-w-0 flex-1 flex-col gap-2.5">
              {([["On time", homeOnTime, "bg-brand"], ["Late", homeLate, "bg-warning-solid"], ["Not yet", homePending, "bg-subtle"]] as const).map(([label, value, dot]) => (
                <div key={label} className="flex items-center gap-1.5">
                  <span aria-hidden="true" className={cn("size-2 rounded-full", dot)} />
                  <dt className="flex-1 text-[13px] leading-[18px] tracking-[0.1px] text-ink-secondary">{label}</dt>
                  <dd className="text-sm leading-5 font-medium text-ink">{value}</dd>
                </div>
              ))}
            </dl>
          </div>
        </SectionCard>

        <section className="surface-ink relative overflow-hidden rounded-[28px] border border-white/35 p-6 text-white shadow-[0_18px_40px_-14px_rgba(33,75,146,0.3)]">
          <h2 className="flex items-center gap-2.5 pt-1.5 font-heading text-lg leading-[26px] font-semibold">
            <MapPin className="size-[22px]" aria-hidden="true" />
            In the office
          </h2>
          <p className="mt-8 text-[72px] leading-none font-light tracking-[-2.16px]">{loading ? "–" : onSite}</p>
          <p className="mt-1.5 text-base leading-6 text-white/85">clocked in on-site, of {officePlanned} planned</p>
          <div className="mt-4 h-2.5 overflow-hidden rounded-[5px] bg-white/20">
            <div className="h-full rounded-[5px] bg-white" style={{ width: `${officePlanned ? Math.min(100, (onSite / officePlanned) * 100) : 0}%` }} />
          </div>
          <p className="mt-5 text-sm leading-5 text-white/[0.78]">
            {busiest
              ? `${format(busiest, "EEEE")} has the most people scheduled at home this week, with ${people(peak)} at home.`
              : "No home days are scheduled this week."}
          </p>
        </section>
      </div>

      <SectionCard>
        <div className="p-6 pb-4">
          <SectionHeader icon={Home} title={everyone ? `Everyone${suffix}` : `Working from home${suffix}`}>
            <SearchInput
              inputId="traffic-search"
              containerClassName="w-full sm:w-60"
              placeholder="Search by name"
              aria-label="Search by employee name"
              value={search}
              onChange={(event) => {
                setSearch(event.target.value)
                setPage(1)
              }}
            />
            <Button variant="outline" size="icon" aria-label="Refresh" onClick={reload}><RefreshCw /></Button>
            <Button variant="outline" nativeButton={false} render={<Link href="/dashboard/work-planning/schedules" />}>
              <Calendar />Edit schedules
            </Button>
          </SectionHeader>
          <div className="mt-4 flex flex-wrap items-center gap-2">
            {chips.map(([key, label]) => (
              <FilterChip key={key} active={filter === key} onClick={() => {
                setFilter(key)
                setPage(1)
              }}>
                {label} {counts[key]}
              </FilterChip>
            ))}
            <FilterChip className="ml-auto" active={everyone} onClick={() => {
              setEveryone(!everyone)
              setPage(1)
            }}>
              Show everyone {employees.length}
            </FilterChip>
          </div>
        </div>
        {failed ? (
          <p role="alert" className="border-t border-line px-6 py-10 text-center text-sm text-alert">
            Unable to load attendance for this date.
          </p>
        ) : (
          <div className="overflow-x-auto border-t border-line">
            <table className="w-full min-w-[920px] text-left text-sm leading-5 text-ink">
              <thead>
                <tr className="border-b border-line text-ink-tertiary [&>th]:px-6 [&>th]:py-3.5 [&>th]:font-normal">
                  <th>Name</th>
                  <th>{everyone ? "Planned" : "Home days"}</th>
                  <th>Clock-in</th>
                  <th>Clock-out</th>
                  <th>Schedule check</th>
                  <th>Status</th>
                  <th><span className="sr-only">Actions</span></th>
                </tr>
              </thead>
              <tbody className="[&>tr]:border-b [&>tr]:border-line [&>tr>td]:px-6 [&>tr>td]:py-3.5">
                {visible.map((row) => (
                  <tr key={row.id}>
                    <td><PersonCell name={row.name} detail={row.agency} /></td>
                    <td>{everyone ? row.planned : homeDays.get(row.id)?.join(", ") ?? "—"}</td>
                    <td className="whitespace-nowrap">{row.clock_in ? clockOf(row.clock_in) : "—"}</td>
                    <td className="whitespace-nowrap">{row.clock_out ? clockOf(row.clock_out) : <span className="text-ink-tertiary">—</span>}</td>
                    <td className={cn(!row.work_day.reconciled_location && "text-ink-secondary")} title={row.work_day.reconciliation_note ?? undefined}>
                      {row.schedule_check ?? "—"}
                    </td>
                    <td>
                      {!row.clock_in ? <TonePill tone="neutral">Not yet</TonePill>
                        : isLate(row) ? <TonePill tone="warning">Late</TonePill>
                        : <TonePill tone="success">Clocked in</TonePill>}
                    </td>
                    <td className="text-right"><WorkDayEditor key={row.id} employee={row} day={day} onSaved={reload} /></td>
                  </tr>
                ))}
                {visible.length === 0 && (
                  <tr>
                    <td colSpan={7} className="py-10! text-center text-ink-tertiary">
                      {loading ? "Loading…" : everyone || home.length ? "No one matches these filters." : `No one is planned to work from home${isToday ? " today" : " on this day"}.`}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        )}
        <Pager className="px-6 py-5" page={page} pageSize={PAGE_SIZE} total={rows.length} onPageChange={setPage} />
      </SectionCard>
    </div>
  )
}

function HomeDonut({ onTime, late, total }: { onTime: number; late: number; total: number }) {
  const radius = 50
  const length = 2 * Math.PI * radius
  const arc = (count: number) => (total ? (count / total) * length : 0)
  return (
    <div className="relative size-28 shrink-0">
      <svg viewBox="0 0 112 112" className="size-full -rotate-90" aria-hidden="true">
        <circle cx="56" cy="56" r={radius} fill="none" strokeWidth="12" className="stroke-subtle" />
        <circle cx="56" cy="56" r={radius} fill="none" strokeWidth="12" className="stroke-warning-solid" strokeDasharray={`${arc(onTime + late)} ${length}`} />
        <circle cx="56" cy="56" r={radius} fill="none" strokeWidth="12" className="stroke-brand" strokeDasharray={`${arc(onTime)} ${length}`} />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center">
        <span className="text-[40px] leading-none font-light tracking-[-1.2px] text-ink">{onTime + late}</span>
        <span className="mt-0.5 text-xs leading-4 tracking-[0.2px] text-ink-tertiary">of {total}</span>
      </div>
    </div>
  )
}

function LocationControl({
  id,
  value,
  emptyLabel,
  onChange,
  disabled,
}: {
  id: string
  value: StaffLocation | null
  emptyLabel: string
  onChange: (location: StaffLocation | null) => void
  disabled: boolean
}) {
  return (
    <Select<StaffLocation | "default"> value={value ?? "default"} disabled={disabled} onValueChange={(next) => {
      onChange(next === "default" ? null : next)
    }}>
      <SelectTrigger id={id} className="w-full">
        <SelectValue>{() => value ? locationLabels[value] : emptyLabel}</SelectValue>
      </SelectTrigger>
      <SelectContent alignItemWithTrigger={false}>
        <SelectItem value="default">{emptyLabel}</SelectItem>
        {Object.entries(locationLabels).map(([location, label]) => (
          <SelectItem key={location} value={location}>{label}</SelectItem>
        ))}
      </SelectContent>
    </Select>
  )
}

function WorkDayEditor({ employee, day, onSaved }: { employee: TrafficEmployee; day: string; onSaved: () => void }) {
  const fieldId = useId()
  const [open, setOpen] = useState(false)
  const [draft, setDraft] = useState(employee.work_day)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState("")
  const future = day > new Date().toISOString().slice(0, 10)
  const needsProgram = draft.planned_location === "client_program"
  const showAssignmentDetail = needsProgram || draft.planned_location === "off_site"
  const invalid = (needsProgram && !draft.assignment_detail?.trim())
    || (draft.reconciled_location && !draft.reconciliation_note?.trim())

  async function save(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (invalid || saving) return
    setSaving(true)
    setError("")
    try {
      await api.saveTrafficWorkDay(day, employee.id, draft)
      setOpen(false)
      toast.success("Work day saved")
      onSaved()
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save the work day.")
    } finally {
      setSaving(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={(next) => {
      if (saving) return
      if (next) {
        setDraft(employee.work_day)
        setError("")
      }
      setOpen(next)
    }}>
      <DialogTrigger render={<Button variant="ghost" size="icon" aria-label={`Edit work day for ${employee.name}`} />}>
        <MoreHorizontal />
      </DialogTrigger>
      <DialogContent className="max-h-[90svh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{employee.name}</DialogTitle>
          <DialogDescription>{day} · Recorded location: {employee.location}</DialogDescription>
        </DialogHeader>
        {employee.work_location_note && (
          <div className="rounded-xl bg-canvas p-3 text-sm text-ink-secondary">
            <p className="font-medium text-ink">Staff work location note</p>
            <p className="mt-1 whitespace-pre-wrap wrap-anywhere">{employee.work_location_note}</p>
          </div>
        )}
        {employee.work_location_note_required && !employee.work_location_note && (
          <p className="text-sm text-warning-text">Staff work location note pending</p>
        )}
        <form className="space-y-4" onSubmit={save}>
          <fieldset disabled={saving} className="space-y-4">
            <div className="grid gap-2">
              <Label htmlFor={`${fieldId}-planned`}>Planned location</Label>
              <LocationControl
                id={`${fieldId}-planned`}
                value={draft.planned_location}
                emptyLabel="Use recurring schedule"
                disabled={saving}
                onChange={(location) => setDraft((current) => ({ ...current, planned_location: location, assignment_detail: null }))}
              />
            </div>
            {showAssignmentDetail && (
              <div className="grid gap-2">
                <Label htmlFor={`${fieldId}-detail`}>{needsProgram ? "Client program name" : "Off-site location (optional)"}</Label>
                <Input
                  id={`${fieldId}-detail`}
                  maxLength={120}
                  required={needsProgram}
                  value={draft.assignment_detail ?? ""}
                  onChange={(event) => setDraft({ ...draft, assignment_detail: event.target.value })}
                />
              </div>
            )}
            {!future && (
              <>
                <div className="grid gap-2">
                  <Label htmlFor={`${fieldId}-reconciled`}>Reconciled location</Label>
                  <LocationControl
                    id={`${fieldId}-reconciled`}
                    value={draft.reconciled_location}
                    emptyLabel="Unreconciled"
                    disabled={saving}
                    onChange={(location) => setDraft((current) => ({
                      ...current,
                      reconciled_location: location,
                      reconciliation_note: location ? current.reconciliation_note : null,
                    }))}
                  />
                </div>
                {draft.reconciled_location && (
                  <div className="grid gap-2">
                    <Label htmlFor={`${fieldId}-reason`}>Reason for reconciliation</Label>
                    <textarea
                      id={`${fieldId}-reason`}
                      className="w-full rounded-lg border bg-background px-3 py-2 text-sm"
                      rows={3}
                      required
                      maxLength={500}
                      value={draft.reconciliation_note ?? ""}
                      onChange={(event) => setDraft({ ...draft, reconciliation_note: event.target.value })}
                    />
                  </div>
                )}
              </>
            )}
          </fieldset>
          {error && <p className="text-sm text-destructive" role="alert">{error}</p>}
          <DialogFooter>
            <Button type="button" variant="outline" disabled={saving} onClick={() => setOpen(false)}>Cancel</Button>
            <Button type="submit" disabled={saving || !!invalid}>{saving ? "Saving…" : "Save work day"}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

function TrafficReportExport({ coverage }: { coverage?: TrafficCoverage | null }) {
  const [kind, setKind] = useState<"pdf" | "csv" | null>(null)
  const [{ start, end }, setRange] = useState(() => initialTrafficReportRange(coverage))
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  async function download(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!kind || busy || start > end) return
    setBusy(true)
    setError("")
    try {
      await downloadTrafficReport(format(start, "yyyy-MM-dd"), format(end, "yyyy-MM-dd"), kind)
      setKind(null)
      toast.success("Report exported")
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to download this report.")
    } finally {
      setBusy(false)
    }
  }
  return (
    <>
      <ExportOptions formats={["pdf", "csv"]} onExport={(selected) => {
        setError("")
        setKind(selected)
      }} />
      <Dialog open={kind !== null} onOpenChange={(open) => {
        if (!open && !busy) setKind(null)
      }}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Export attendance</DialogTitle>
            <DialogDescription>Choose a date range for the Interactive Digital report.</DialogDescription>
          </DialogHeader>
          <form className="space-y-4" onSubmit={download}>
            <fieldset disabled={busy} className="flex flex-wrap gap-3">
              <div className="grid gap-2">
                <span className="text-sm font-medium">From</span>
                <TrafficDateControl label="Report start date" date={start} coverage={coverage} onChange={(start) => setRange((current) => ({ ...current, start }))} />
              </div>
              <div className="grid gap-2">
                <span className="text-sm font-medium">Through</span>
                <TrafficDateControl label="Report end date" date={end} coverage={coverage} onChange={(end) => setRange((current) => ({ ...current, end }))} />
              </div>
            </fieldset>
            {start > end && <p role="alert" className="text-sm text-destructive">Choose an end date on or after the start date.</p>}
            {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
            <DialogFooter>
              <Button type="button" variant="outline" disabled={busy} onClick={() => setKind(null)}>Cancel</Button>
              <Button type="submit" disabled={busy || start > end}>{busy ? "Downloading…" : `Download ${kind?.toUpperCase()}`}</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </>
  )
}
