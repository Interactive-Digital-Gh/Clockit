"use client"

import { useState } from "react"
import { Calendar, ChevronRight, Home, MapPin, Minus, X } from "lucide-react"
import { addDays, format } from "date-fns"

import { RequireRole } from "@/components/require-role"
import { ScheduleEditor } from "@/components/schedule-editor"
import { PageHeader } from "@/components/ui/page-header"
import { FilterChip, InitialsAvatar, Pager, PeriodStepper, PersonCell, SectionCard, SectionHeader } from "@/components/ui/section-card"
import { useTrafficDays } from "@/hooks/use-traffic"
import { weekLabel, workWeek } from "@/lib/attendance-insights"
import { planKind, type PlanKind } from "@/lib/traffic-plan"
import { cn } from "@/lib/utils"
import type { TrafficEmployee } from "@/lib/types"

type Scope = "all" | "home" | "office" | "away"
interface Person {
  id: string
  name: string
  agency: string
  /** One entry per weekday; undefined when the person is not on the roster that day or the day could not be loaded. */
  days: (TrafficEmployee | undefined)[]
}

const KIND_LABEL: Record<PlanKind, string> = { home: "Home", office: "Office", away: "Offsite work", off: "Off", unset: "Not set" }

export default function TrafficSchedulesPage() {
  return (
    <RequireRole allowed={["traffic"]} allow={(profile) => !!profile.traffic_coverage}>
      {() => <Schedules />}
    </RequireRole>
  )
}

function Schedules() {
  const [anchor, setAnchor] = useState(() => new Date())
  const [scope, setScope] = useState<Scope>("all")
  const [page, setPage] = useState(1)
  const [selectedId, setSelectedId] = useState<string | null>(null)

  const week = workWeek(anchor)
  const weekKeys = week.map((d) => format(d, "yyyy-MM-dd"))
  const { byDay, loading, reload } = useTrafficDays(weekKeys)

  const roster = new Map<string, Person>()
  weekKeys.forEach((key, index) => {
    for (const row of byDay[key] ?? []) {
      const person = roster.get(row.id) ?? { id: row.id, name: row.name, agency: row.agency, days: [] }
      person.days[index] = row
      roster.set(row.id, person)
    }
  })
  const everyone = [...roster.values()].sort((a, b) => a.name.localeCompare(b.name))
  const homeCount = (person: Person) => person.days.filter((row) => row && planKind(row) === "home").length
  const withHome = everyone.filter((person) => homeCount(person) > 0)
  const withOffsite = everyone.filter((person) => person.days.some((row) => row && planKind(row) === "away"))
  const officeOnly = everyone.filter((person) => person.days.some((row) => row && planKind(row) === "office")
    && weekKeys.every((_, i) => person.days[i] && ["office", "off"].includes(planKind(person.days[i]!))))
  const rows = { all: everyone, home: withHome, away: withOffsite, office: officeOnly }[scope]
  const selected = everyone.find((person) => person.id === selectedId) ?? null
  const pageSize = selected ? 10 : 8
  const visible = rows.slice((page - 1) * pageSize, page * pageSize)
  const unavailable = !loading && weekKeys.every((key) => byDay[key] === null)

  function stepWeek(by: number) {
    setAnchor(addDays(anchor, by * 7))
    setPage(1)
  }
  const chips: [Scope, string, number][] = [
    ["all", "Everyone", everyone.length],
    ["home", "Has home days", withHome.length],
    ["away", "Has offsite work", withOffsite.length],
    ["office", "Office only", officeOnly.length],
  ]

  return (
    <div className="flex flex-col gap-4">
      <PageHeader title="Work schedules" description="Interactive Digital · weekly assignments and staff rotations" />
      <div className={cn("grid items-start gap-4", selected && "xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]")}>
        <SectionCard>
          <div className="p-6 pb-4">
            <SectionHeader icon={Calendar} title={`Week of ${format(week[0], "d MMMM")}`}>
              <PeriodStepper label={weekLabel(week)} onPrevious={() => stepWeek(-1)} onNext={() => stepWeek(1)} />
            </SectionHeader>
            <div className="mt-4 flex flex-wrap items-center gap-2">
              {chips.map(([key, label, count]) => (
                <FilterChip key={key} active={scope === key} onClick={() => {
                  setScope(key)
                  setPage(1)
                }}>
                  {label} {count}
                </FilterChip>
              ))}
              {!selected && (
                <p className="ml-auto text-[13px] leading-[18px] tracking-[0.1px] text-ink-tertiary">Select a person to edit their schedule</p>
              )}
            </div>
          </div>
          <div className="overflow-x-auto border-t border-line">
            <table className={cn("w-full text-left text-sm leading-5 text-ink", selected ? "min-w-[680px]" : "min-w-[1040px]")}>
              <thead>
                <tr className="border-b border-line text-ink-tertiary [&>th]:px-3 [&>th]:py-3.5 [&>th]:font-normal [&>th:first-child]:pl-6">
                  <th>Name</th>
                  {week.map((d, index) => (
                    <th key={weekKeys[index]} className="text-center whitespace-nowrap">{format(d, selected ? "EEE" : "EEE d")}</th>
                  ))}
                  {!selected && <th>Home days</th>}
                  {!selected && <th>Runs</th>}
                  <th className="w-12"><span className="sr-only">Edit</span></th>
                </tr>
              </thead>
              <tbody>
                {visible.map((person) => {
                  const count = homeCount(person)
                  const runs = new Set(person.days.flatMap((row) => row ? [row.repeat_label, row.work_day.planned_location && "This week only"].filter(Boolean) : []))
                  const active = person.id === selectedId
                  return (
                    <tr
                      key={person.id}
                      tabIndex={0}
                      aria-selected={active}
                      aria-label={`Edit schedule for ${person.name}`}
                      className={cn(
                        "cursor-pointer border-b border-line outline-none transition-colors hover:bg-canvas focus-visible:bg-canvas [&>td]:px-3 [&>td]:py-3.5 [&>td:first-child]:pl-6",
                        active && "bg-canvas shadow-[inset_3px_0_0_var(--hr-bg-brand)]"
                      )}
                      onClick={() => setSelectedId(person.id)}
                      onKeyDown={(event) => {
                        if (event.key !== "Enter" && event.key !== " ") return
                        event.preventDefault()
                        setSelectedId(person.id)
                      }}
                    >
                      <td><PersonCell name={person.name} detail={person.agency} /></td>
                      {weekKeys.map((key, index) => (
                        <td key={key} className="text-center"><DayCell row={person.days[index]} compact={!!selected} /></td>
                      ))}
                      {!selected && (
                        <td className={cn("font-medium whitespace-nowrap", !count && "text-ink-tertiary")}>{count ? `${count} of 5` : "None"}</td>
                      )}
                      {!selected && (
                        <td className={cn("whitespace-nowrap", count ? "text-ink-secondary" : "text-ink-tertiary")}>
                          {[...runs].join(" + ") || "—"}
                        </td>
                      )}
                      <td className="pr-6!"><ChevronRight className="ml-auto size-5 text-ink-tertiary" aria-hidden="true" /></td>
                    </tr>
                  )
                })}
                {visible.length === 0 && (
                  <tr>
                    <td colSpan={9} className="border-b border-line px-6 py-10 text-center text-ink-tertiary">
                      {loading ? "Loading…" : unavailable ? "This week is outside the dates you can view." : "No one matches this filter."}
                    </td>
                  </tr>
                )}
              </tbody>
              {!selected && everyone.length > 0 && (
                <tfoot>
                  <tr className="border-b border-line bg-canvas font-medium [&>td]:px-3 [&>td]:py-[18px] [&>td:first-child]:pl-6">
                    <td>In the office</td>
                    {weekKeys.map((key) => {
                      const day = byDay[key]
                      return (
                        <td key={key} className="text-center whitespace-nowrap">
                          {day ? `${day.filter((row) => planKind(row) === "office").length} of ${day.length}` : "—"}
                        </td>
                      )
                    })}
                    <td colSpan={3} className="text-[13px] leading-[18px] font-normal tracking-[0.1px] text-ink-tertiary">Planned, of everyone on the roster</td>
                  </tr>
                </tfoot>
              )}
            </table>
          </div>
          <Pager className="px-6 py-5" page={page} pageSize={pageSize} total={rows.length} onPageChange={setPage} />
        </SectionCard>

        {selected && (
          <SectionCard className="flex flex-col p-6 xl:sticky xl:top-4 xl:min-h-[560px]" aria-label={`Schedule for ${selected.name}`}>
            <div className="flex items-center gap-3.5 border-b border-line pb-5">
              <InitialsAvatar name={selected.name} className="size-[52px]" />
              <div className="min-w-0 flex-1">
                <h2 className="truncate text-xl leading-7 font-semibold tracking-[-0.2px] text-ink">{selected.name}</h2>
                <p className="truncate text-[13px] leading-[18px] tracking-[0.1px] text-ink-tertiary">{selected.agency}</p>
              </div>
              <button type="button" aria-label="Close editor" onClick={() => setSelectedId(null)}
                className="flex size-10 shrink-0 items-center justify-center rounded-full border border-line bg-canvas text-ink transition-colors outline-none hover:border-line-strong focus-visible:ring-3 focus-visible:ring-ring/40">
                <X className="size-4" aria-hidden="true" />
              </button>
            </div>
            <ScheduleEditor key={`${selected.id}:${weekKeys[0]}`} employeeId={selected.id} week={weekKeys[0]} trafficWorkspace
              onCancel={() => setSelectedId(null)} onSaved={() => { reload(); setSelectedId(null) }} />
          </SectionCard>
        )}
      </div>
    </div>
  )
}

function DayCell({ row, compact }: { row?: TrafficEmployee; compact: boolean }) {
  if (!row) return <span className="text-ink-tertiary">—</span>
  const kind = planKind(row)
  const Icon = kind === "home" ? Home : kind === "office" || kind === "away" ? MapPin : Minus
  return (
    <span
      title={row.planned}
      className={cn(
        "inline-flex h-8 items-center justify-center gap-1.5 rounded-[10px] text-xs leading-4 font-semibold tracking-[0.2px]",
        compact ? "w-[72px]" : "w-[104px]",
        kind === "home" ? "bg-brand-subtle text-brand" : "border border-line bg-canvas text-ink-secondary",
        (kind === "off" || kind === "unset") && "text-ink-tertiary"
      )}
    >
      <Icon className="size-4" aria-hidden="true" />
      <span className={cn(compact && "sr-only")}>{KIND_LABEL[kind]}</span>
    </span>
  )
}
