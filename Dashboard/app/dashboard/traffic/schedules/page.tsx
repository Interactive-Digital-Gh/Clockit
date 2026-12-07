"use client"

import { useState } from "react"
import { toast } from "sonner"
import { Bell, Calendar, ChevronRight, Home, MapPin, Minus, X } from "lucide-react"
import { addDays, format } from "date-fns"

import { RequireRole } from "@/components/require-role"
import { Button } from "@/components/ui/button"
import { PageHeader } from "@/components/ui/page-header"
import { FilterChip, InitialsAvatar, Pager, PeriodStepper, PersonCell, SectionCard, SectionHeader } from "@/components/ui/section-card"
import { useTrafficDays } from "@/hooks/use-traffic"
import { api } from "@/lib/api"
import { weekLabel, workWeek } from "@/lib/attendance-insights"
import { planKind, type PlanKind } from "@/lib/traffic-plan"
import { cn } from "@/lib/utils"
import type { TrafficEmployee } from "@/lib/types"

type Scope = "all" | "home" | "office"
interface Person {
  id: string
  name: string
  agency: string
  /** One entry per weekday; undefined when the person is not on the roster that day or the day could not be loaded. */
  days: (TrafficEmployee | undefined)[]
}

const KIND_LABEL: Record<PlanKind, string> = { home: "Home", office: "Office", away: "Off-site", off: "Off", unset: "Not set" }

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
  const rows = scope === "home" ? withHome : scope === "office" ? everyone.filter((person) => homeCount(person) === 0) : everyone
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
    ["office", "Office only", everyone.length - withHome.length],
  ]

  return (
    <div className="flex flex-col gap-4">
      <PageHeader title="WFH schedules" description="Interactive Digital · who works from home on which days" />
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
                <p className="ml-auto text-[13px] leading-[18px] tracking-[0.1px] text-ink-tertiary">Tap a person to set their home days</p>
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
                  const dated = person.days.some((row) => row && row.work_day.planned_location === "home")
                  const active = person.id === selectedId
                  return (
                    <tr
                      key={person.id}
                      tabIndex={0}
                      aria-selected={active}
                      aria-label={`Set home days for ${person.name}`}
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
                          {!count ? "—" : dated ? "This week only" : "Recurring"}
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
          <HomeDaysEditor
            key={`${selected.id}:${weekKeys[0]}:${selected.days.map((row) => row?.work_day.revision ?? "-").join(".")}`}
            person={selected}
            week={week}
            weekKeys={weekKeys}
            onClose={() => setSelectedId(null)}
            onSaved={() => {
              reload()
              setSelectedId(null)
            }}
            onConflict={reload}
          />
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

function HomeDaysEditor({
  person,
  week,
  weekKeys,
  onClose,
  onSaved,
  onConflict,
}: {
  person: Person
  week: Date[]
  weekKeys: string[]
  onClose: () => void
  onSaved: () => void
  onConflict: () => void
}) {
  const initial = weekKeys.map((_, index) => {
    const row = person.days[index]
    return !!row && planKind(row) === "home"
  })
  const [draft, setDraft] = useState(initial)
  const [saving, setSaving] = useState(false)
  const changed = draft.map((value, index) => value !== initial[index])
  const dirty = changed.some(Boolean)
  const firstName = person.name.split(" ")[0]
  const replaced = person.days.filter((row, index) => row && changed[index] && ["away", "off"].includes(planKind(row)))

  async function save() {
    if (!dirty || saving) return
    setSaving(true)
    try {
      for (let index = 0; index < weekKeys.length; index++) {
        const row = person.days[index]
        if (!row || !changed[index]) continue
        await api.saveTrafficWorkDay(weekKeys[index], person.id, {
          ...row.work_day,
          planned_location: draft[index] ? "home" : "office",
          assignment_detail: null,
        })
      }
      toast.success(`Home days saved for ${firstName}`)
      onSaved()
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not save the home days.")
      onConflict()
    } finally {
      setSaving(false)
    }
  }

  return (
    <SectionCard className="flex flex-col p-6 xl:sticky xl:top-4 xl:min-h-[560px]" aria-label={`Home days for ${person.name}`}>
      <div className="flex items-center gap-3.5 border-b border-line pb-5">
        <InitialsAvatar name={person.name} className="size-[52px]" />
        <div className="min-w-0 flex-1">
          <h2 className="truncate text-xl leading-7 font-semibold tracking-[-0.2px] text-ink">{person.name}</h2>
          <p className="truncate text-[13px] leading-[18px] tracking-[0.1px] text-ink-tertiary">{person.agency}</p>
        </div>
        <button
          type="button"
          aria-label="Close"
          disabled={saving}
          onClick={onClose}
          className="flex size-10 shrink-0 items-center justify-center rounded-full border border-line bg-canvas text-ink transition-colors outline-none hover:border-line-strong focus-visible:ring-3 focus-visible:ring-ring/40"
        >
          <X className="size-4" aria-hidden="true" />
        </button>
      </div>

      <h3 className="mt-5 font-sans text-[13px] leading-[18px] font-semibold tracking-[0.1px] text-ink">
        Home days · {format(week[0], "d MMM")} to {format(week[4], "d MMM")}
      </h3>
      <div className="mt-2.5 grid grid-cols-5 gap-2">
        {week.map((d, index) => {
          const row = person.days[index]
          return (
            <button
              key={weekKeys[index]}
              type="button"
              aria-pressed={draft[index]}
              disabled={!row || saving}
              title={row ? `Planned: ${row.planned}` : "Not on the roster this day"}
              onClick={() => setDraft(draft.map((value, i) => (i === index ? !value : value)))}
              className={cn(
                "h-14 rounded-2xl text-[13px] leading-[18px] font-semibold tracking-[0.1px] transition-colors outline-none focus-visible:ring-3 focus-visible:ring-ring/40 disabled:opacity-40",
                draft[index]
                  ? "bg-brand text-white shadow-[0_6px_14px_-6px_rgba(33,75,146,0.25)]"
                  : "border border-line bg-canvas text-ink-secondary hover:border-line-strong"
              )}
            >
              {format(d, "EEE")}
            </button>
          )
        })}
      </div>
      <p className="mt-3 text-[13px] leading-[18px] tracking-[0.1px] text-ink-tertiary">
        Changes apply to this week only. Days you switch off are planned in the office.
      </p>
      {replaced.length > 0 && (
        <p className="mt-2 text-[13px] leading-[18px] tracking-[0.1px] text-warning-text">
          This replaces {replaced.map((row) => row!.planned).join(", ")} on the days you changed.
        </p>
      )}

      <div className="mt-5 flex gap-3 rounded-2xl bg-info-bg px-4 py-3.5">
        <Bell className="mt-0.5 size-5 shrink-0 text-info-text" aria-hidden="true" />
        <p className="text-[13px] leading-[18px] tracking-[0.1px] text-ink">
          On home days, {firstName} clocks in from the app or the web without scanning. No home location is needed.
        </p>
      </div>

      <div className="mt-auto flex justify-end gap-3 pt-8">
        <Button variant="outline" size="lg" className="h-12" disabled={saving} onClick={onClose}>Cancel</Button>
        <Button size="lg" className="h-12 shadow-action" disabled={!dirty || saving} onClick={save}>
          {saving ? "Saving…" : "Save schedule"}
        </Button>
      </div>
    </SectionCard>
  )
}
