"use client"

import { useEffect, useState, type ComponentProps } from "react"
import { addDays, differenceInCalendarWeeks, format, parseISO } from "date-fns"
import { Bell, ChevronDown } from "lucide-react"
import { toast } from "sonner"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { cn } from "@/lib/utils"
import { api, ApiError } from "@/lib/api"
import type { ScheduleWeek, StaffLocation, WorkMode, WorkPattern } from "@/lib/types"

export const workLabels: Record<WorkMode, string> = {
  office: "In the office", remote: "Work from home", off_site: "Offsite work", off: "Off duty",
}
const dayNames = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"]
const monthBlocks = ["Days 1–7", "Days 8–14", "Days 15–21", "Days 22–28", "Days 29–end"]
const selectStyle = "min-h-10 min-w-0 rounded-xl border border-line bg-canvas px-2 py-2 text-sm text-ink"
const normalWeek = (mode: WorkMode = "office"): WorkMode[] => [mode, mode, mode, mode, mode, "off", "off"]

function ScheduleSelect({ className, ...props }: ComponentProps<"select">) {
  return <span className="relative inline-grid min-w-0 max-w-full">
    <select {...props} className={cn(className, "peer appearance-none pe-9 forced-colors:appearance-auto")} />
    <ChevronDown aria-hidden="true" className="pointer-events-none absolute end-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground peer-disabled:opacity-50 forced-colors:hidden" />
  </span>
}

interface EditorProps {
  employeeId: string
  week: string
  trafficWorkspace?: boolean
  placementType?: string
  onSaved: () => void
  onCancel: () => void
  onRemove?: (version: string) => Promise<void>
}

function weeksFrom(pattern: WorkPattern | null, start: string) {
  if (!pattern) return [normalWeek()]
  if (pattern.pattern === "monthly") return pattern.weeks
  const elapsed = differenceInCalendarWeeks(parseISO(start), parseISO(pattern.starts_on), { weekStartsOn: 1 })
  return pattern.weeks.map((_, index, weeks) => weeks[(index + elapsed) % weeks.length])
}

export function ScheduleEditor(props: EditorProps) {
  const { employeeId, week, trafficWorkspace = false } = props
  const [data, setData] = useState<ScheduleWeek | null>(null)
  const [error, setError] = useState("")
  const [refresh, setRefresh] = useState(0)
  useEffect(() => {
    let current = true
    api.scheduleWeek(employeeId, week, trafficWorkspace)
      .then((value) => { if (current) setData(value) })
      .catch((err) => { if (current) setError(err instanceof Error ? err.message : "Could not load the schedule.") })
    return () => { current = false }
  }, [employeeId, week, trafficWorkspace, refresh])
  function reload() {
    setData(null)
    setError("")
    setRefresh((value) => value + 1)
  }
  if (error) return <p role="alert" className="text-sm">{error} <Button variant="outline" onClick={reload}>Try again</Button></p>
  if (!data) return <p role="status" className="py-4 text-sm">Loading schedule…</p>
  return <ScheduleFields {...props} data={data} reload={reload} />
}

type Repeat = "once" | "1" | "2" | "3" | "monthly" | "custom"

function repeatFor(pattern: WorkPattern | null): Repeat {
  if (!pattern) return "once"
  if (pattern.pattern === "monthly") return "monthly"
  const n = pattern.weeks.length
  return n === 1 ? "1" : n === 2 ? "2" : n === 3 ? "3" : "custom"
}

function weekdayIndex(day: string) {
  return (parseISO(day).getDay() + 6) % 7
}

function locationMode(location: StaffLocation): WorkMode {
  if (location === "home") return "remote"
  if (location === "client_program") return "off_site"
  return location
}

const presets: Record<string, WorkMode[]> = {
  "one-one": ["remote", "office"],
  "two-two": ["remote", "remote", "office", "office"],
  "month-one": ["remote", "office", "office", "office", "office"],
  "month-two": ["remote", "remote", "office", "office", "office"],
}

function ScheduleFields({ employeeId, week, data, trafficWorkspace = false, placementType, onSaved, onCancel, onRemove, reload }: EditorProps & { data: ScheduleWeek; reload: () => void }) {
  const originalRepeat = repeatFor(data.pattern)
  const originalWeeks = weeksFrom(data.pattern, week)
  const [repeat, setRepeat] = useState<Repeat>("once")
  const [custom, setCustom] = useState(data.pattern && originalRepeat === "custom" ? String(data.pattern.weeks.length) : "")
  const [assignments, setAssignments] = useState(() => data.days.map(day => day.assignment))
  const [draftWeeks, setDraftWeeks] = useState(originalWeeks)
  const [selectedBlock, setSelectedBlock] = useState(0)
  const [saving, setSaving] = useState(false)
  const [conflict, setConflict] = useState(false)
  const [shiftStart, setShiftStart] = useState(data.pattern?.shift_hours?.start ?? "")
  const [shiftEnd, setShiftEnd] = useState(data.pattern?.shift_hours?.end ?? "")
  const security = placementType === "Security Officer"
  const end = security
    ? (shiftStart ? `${String((Number(shiftStart.slice(0, 2)) + 12) % 24).padStart(2, "0")}${shiftStart.slice(2)}` : "")
    : shiftEnd
  const hoursComplete = (!shiftStart && !end) || (!!shiftStart && !!end && shiftStart !== end)
  const shiftHours = shiftStart && end ? { start: shiftStart, end } : null
  const hoursChanged = Boolean(placementType && (data.pattern?.shift_hours?.start !== shiftHours?.start || data.pattern?.shift_hours?.end !== shiftHours?.end))

  const recurring = repeat !== "once"
  const monthly = repeat === "monthly"
  const validCustom = /^\d+$/.test(custom) && Number(custom) >= 1 && Number(custom) <= 52
  const valid = repeat !== "custom" || validCustom
  const count = repeat === "custom" ? (validCustom ? Number(custom) : 1)
    : monthly ? 5 : repeat === "once" ? 1 : Number(repeat)
  // Keep the other drafted weeks while someone types a shorter intermediate number.
  const weeks = Array.from({ length: count }, (_, i) => draftWeeks[i] ?? normalWeek())
  const block = Math.min(selectedBlock, count - 1)
  const blockLabel = (i: number) => monthly ? monthBlocks[i] : `Week ${i + 1}`
  const start = monthly ? format(addDays(parseISO(week), 6), "yyyy-MM-01") : week
  const changes = data.days.flatMap((day, i) => assignments[i] === day.assignment ? []
    : [{ day: day.day, revision: day.revision, location: assignments[i] }])
  const dirty = recurring ? valid && hoursComplete && (!data.pattern || monthly !== (data.pattern.pattern === "monthly")
    || JSON.stringify(weeks) !== JSON.stringify(originalWeeks) || hoursChanged) : changes.length > 0
  const weekStart = addDays(parseISO(week), 7 * block)
  const dateLabel = monthly ? blockLabel(block) : `${format(weekStart, "d MMM")} to ${format(addDays(weekStart, 4), "d MMM")}`

  function changeWeek(index: number, days: WorkMode[]) {
    setDraftWeeks(current => Array.from({ length: Math.max(current.length, index + 1) },
      (_, i) => i === index ? days : current[i] ?? normalWeek()))
  }

  function changeRepeat(next: Repeat) {
    if (!recurring && next !== "once" && next !== "monthly") {
      const first = [...draftWeeks[0]]
      for (const [i, day] of data.days.entries()) {
        const assignment = assignments[i]
        if (assignment && (!data.pattern || assignment !== day.assignment)) {
          first[weekdayIndex(day.day)] = locationMode(assignment)
        }
      }
      changeWeek(0, first)
    }
    setRepeat(next)
    setSelectedBlock(0)
  }

  function preset(value: string) {
    if (value.startsWith("home-week-")) {
      const homeWeek = Number(value.slice("home-week-".length))
      setDraftWeeks(weeks.map((days, i) => days.map((mode, d) => d >= 5 ? mode : i === homeWeek ? "remote" : "office")))
      return
    }
    const next = presets[value].map(normalWeek)
    setDraftWeeks(next)
    if (value.startsWith("month")) setRepeat("monthly")
    else if (next.length === 2) setRepeat("2")
    else {
      setRepeat("custom")
      setCustom(String(next.length))
    }
    setSelectedBlock(0)
  }

  function assign(index: number, location: StaffLocation | null) {
    setAssignments(current => current.map((old, i) => i === index ? location : old))
  }

  function dayMode(index: number) {
    if (recurring) return weeks[block][index]
    const i = data.days.findIndex(day => weekdayIndex(day.day) === index)
    if (i < 0) return undefined
    return assignments[i] ? locationMode(assignments[i]) : data.days[i].regular
  }

  function toggleDay(index: number, mode: "remote" | "off_site") {
    if (recurring) {
      const original = originalWeeks[block]?.[index] ?? normalWeek()[index]
      const next = weeks[block][index] !== mode ? mode : original === mode ? "office" : original
      changeWeek(block, weeks[block].map((old, i) => i === index ? next : old))
      return
    }
    const i = data.days.findIndex(day => weekdayIndex(day.day) === index)
    if (i < 0) return
    const initial = data.days[i].assignment
    const originalMode = initial ? locationMode(initial) : data.days[i].regular
    if (dayMode(index) === mode) {
      assign(i, originalMode === mode ? "office" : initial)
    } else {
      assign(i, originalMode === mode ? initial : mode === "remote" ? "home" : mode)
    }
  }

  async function save() {
    if (!dirty || saving || conflict) return
    setSaving(true)
    try {
      if (recurring) {
        await api.saveWorkPattern(employeeId, data.version, {
          pattern: monthly ? "monthly" : "cycle", starts_on: start, weeks,
          ...(placementType ? { shift_hours: shiftHours } : {}),
        }, trafficWorkspace)
      } else {
        await api.saveScheduleWeek(employeeId, week, data.version, changes, trafficWorkspace)
      }
      toast.success("Work schedule saved")
      onSaved()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not save the schedule.")
      setConflict(err instanceof ApiError && err.status === 409)
    } finally { setSaving(false) }
  }

  const repeatControl = <div className="grid items-start gap-3 sm:grid-cols-2">
    <label className="grid gap-1.5 text-sm font-medium">Repeat
      <ScheduleSelect className={selectStyle} value={repeat} disabled={!data.can_repeat} onChange={e => changeRepeat(e.target.value as Repeat)}>
        <option value="once">This week only</option>
        {data.can_repeat && <>
          <option value="1">Weekly</option>
          <option value="2">Every 2 weeks</option>
          <option value="3">Every 3 weeks</option>
          <option value="monthly">Monthly</option>
          <option value="custom">Custom…</option>
        </>}
      </ScheduleSelect>
    </label>
    {!trafficWorkspace && !recurring && data.pattern && (
      <Button variant="outline" className="self-end justify-self-start" onClick={() => changeRepeat(originalRepeat)}>
        Edit recurring schedule
      </Button>
    )}
    {repeat === "custom" && <label className="grid gap-1.5 text-sm font-medium">Number of weeks
      <Input className="h-10 rounded-xl" type="number" inputMode="numeric" min="1" max="52" step="1"
        placeholder="1–52" value={custom} aria-invalid={custom !== "" && !valid} onChange={e => setCustom(e.target.value)} />
      {!valid && custom !== "" && <span className="text-xs font-normal text-destructive">Enter a whole number from 1 to 52.</span>}
    </label>}
  </div>

  const blockPicker = <label className="flex flex-wrap items-center justify-between gap-2 text-sm font-medium">
    {monthly ? "Date block" : "Rotation week"}
    <ScheduleSelect className={selectStyle} value={block} onChange={e => setSelectedBlock(Number(e.target.value))}>
      {weeks.map((_, i) => <option key={i} value={i}>{blockLabel(i)}{!monthly && ` · ${format(addDays(parseISO(start), 7 * i), "d MMM")}`}</option>)}
    </ScheduleSelect>
  </label>

  const presetControl = <label className="grid gap-1.5 text-sm font-medium">Apply a preset
    <ScheduleSelect className={selectStyle} value="" onChange={e => preset(e.target.value)}>
      <option value="" disabled>Choose a pattern to customise…</option>
      {!monthly && count > 1 && <option value={`home-week-${block}`}>Only week {block + 1} at home</option>}
      <option value="one-one">1 week home, 1 week in the office</option>
      <option value="two-two">2 weeks home, 2 weeks in the office</option>
      <option value="month-one">Home on days 1–7 each month</option>
      <option value="month-two">Home on days 1–14 each month</option>
    </ScheduleSelect>
  </label>

  function patternFields(i: number) {
    return <fieldset key={i} className="min-w-0 space-y-2 rounded-lg border p-3">
      <legend className="px-1 text-sm font-medium">{blockLabel(i)}</legend>
      <label className="flex items-center justify-between gap-2 text-sm font-medium">Set Monday–Friday
        <ScheduleSelect className={selectStyle} aria-label={`Set Monday–Friday, ${blockLabel(i)}`} value=""
          onChange={e => changeWeek(i, weeks[i].map((mode, d) => d < 5 ? e.target.value as WorkMode : mode))}>
          <option value="" disabled>Choose location</option>
          {Object.entries(workLabels).map(([key, title]) => <option key={key} value={key}>{title}</option>)}
        </ScheduleSelect>
      </label>
      {weeks[i].map((mode, d) => <label key={d} className="flex items-center justify-between gap-2 text-sm">{dayNames[d]}
        <ScheduleSelect className={selectStyle} aria-label={`${blockLabel(i)} ${dayNames[d]}`} value={mode}
          onChange={e => changeWeek(i, weeks[i].map((old, index) => index === d ? e.target.value as WorkMode : old))}>
          {Object.entries(workLabels).map(([key, title]) => <option key={key} value={key}>{title}</option>)}
        </ScheduleSelect>
      </label>)}
    </fieldset>
  }

  const datedFields = <div className="divide-y border-y">
    {data.days.map((day, i) => <label key={day.day} className="flex items-center justify-between gap-2 py-1.5 text-sm">
      <span>{format(parseISO(day.day), "EEE d MMM")}{day.public_holiday && <span className="block text-xs text-ink-tertiary">{day.public_holiday}</span>}</span>
      <ScheduleSelect className={selectStyle} value={assignments[i] ?? ""} onChange={e => assign(i, (e.target.value || null) as StaffLocation | null)}>
        <option value="">{day.public_holiday ? "Public holiday · Off duty" : day.regular ? `Usual · ${workLabels[day.regular]}` : "No assignment"}</option>
        <option value="office">{workLabels.office}</option>
        <option value="home">{workLabels.remote}</option>
        <option value="off_site">{workLabels.off_site}{day.assignment === "off_site" && day.detail ? ` · ${day.detail}` : ""}</option>
        <option value="off">{workLabels.off}</option>
        {day.assignment === "client_program" && <option value="client_program">Client program · {day.detail}</option>}
      </ScheduleSelect>
    </label>)}
  </div>

  const repeatNote = monthly ? `Each month resets on the 1st, starting ${format(parseISO(start), "d MMM yyyy")}.`
    : `Week 1 starts ${format(parseISO(start), "d MMM yyyy")}.`
  return <fieldset disabled={saving} className="flex min-w-0 flex-1 flex-col pt-5">
    {placementType && <div className="mb-4 rounded-xl border border-line bg-canvas p-3">
      <p className="text-sm font-semibold">Shift hours (Ghana time)</p>
      {recurring ? <>
        <div className="mt-2 grid grid-cols-2 gap-3">
          <label className="grid gap-1 text-sm">Start time
            <Input className="h-10" type="time" value={shiftStart} onChange={event => setShiftStart(event.target.value)} />
          </label>
          <label className="grid gap-1 text-sm">End time
            <Input className="h-10" type="time" value={end} readOnly={security} onChange={event => setShiftEnd(event.target.value)} />
          </label>
        </div>
        <p className="mt-2 text-xs text-ink-secondary">
          {security ? "12-hour shifts with a check-in every two hours." : "These hours apply to working days in this pattern."}
          {shiftStart && end && end < shiftStart && " The shift ends the following day."}
          {shiftStart && end && end < shiftStart && " Set account access through the day of the final clock-out."}
        </p>
        {!hoursComplete && <p className="mt-1 text-xs text-destructive">Choose two different times or clear both fields.</p>}
        {security && shiftStart && <Button size="sm" variant="ghost" onClick={() => { setShiftStart(""); setShiftEnd("") }}>Clear shift hours</Button>}
      </> : <p className="mt-1 text-sm text-ink-secondary">{data.pattern?.shift_hours
        ? `${data.pattern.shift_hours.start}–${data.pattern.shift_hours.end}`
        : "Choose a repeating schedule to set shift hours."}</p>}
    </div>}
    {recurring && valid && count > 1 && <div className="mb-4">{blockPicker}</div>}
    {(["remote", "off_site"] as const).map(mode => {
      const label = mode === "remote" ? "Home days" : "Offsite work"
      return <fieldset key={mode} className="mb-4 min-w-0">
        <legend className="font-sans text-[13px] leading-[18px] font-semibold tracking-[0.1px] text-ink">
          {label}{mode === "remote" && ` · ${dateLabel}`}
        </legend>
        <div className="mt-2.5 grid grid-cols-5 gap-2">
          {dayNames.slice(0, 5).map((name, i) => {
            const current = dayMode(i)
            const active = current === mode
            return <button key={name} type="button" aria-label={`${label}, ${name}`} aria-pressed={active}
              disabled={current === undefined} title={current ? workLabels[current] : current === null ? "No assignment" : "Outside the roster"}
              onClick={() => toggleDay(i, mode)} className={cn(
                "h-14 rounded-2xl text-[13px] leading-[18px] font-semibold tracking-[0.1px] transition-colors outline-none focus-visible:ring-3 focus-visible:ring-ring/40 disabled:opacity-40",
                active ? "bg-brand text-white shadow-[0_6px_14px_-6px_rgba(33,75,146,0.25)]" : "border border-line bg-canvas text-ink-secondary hover:border-line-strong"
              )}>{name.slice(0, 3)}</button>
          })}
        </div>
      </fieldset>
    })}
    <p className="mb-4 text-[13px] leading-[18px] tracking-[0.1px] text-ink-tertiary">Turn off a saved home or offsite day to schedule it in the office.</p>
    {repeatControl}
    {recurring && valid && <p className="mt-2 text-xs text-ink-tertiary">{repeatNote} Dated assignments take priority.</p>}
    {!recurring && data.days.some((d, i) => d.assignment !== assignments[i] && (d.detail || d.assignment === "off" || d.regular === "off")) &&
      <p className="mt-2 text-xs text-warning-text">Saving replaces the existing assignment on the days you changed.</p>}
    <details className="mt-3 text-sm">
      <summary className="w-fit cursor-pointer rounded text-[13px] font-medium text-ink-secondary">More schedule options</summary>
      <div className="mt-3 space-y-3">{recurring ? <>{presetControl}{patternFields(block)}</> : datedFields}</div>
      {onRemove && data.pattern && recurring && <Button variant="destructive" size="sm" className="mt-3" disabled={conflict} onClick={async () => {
        setSaving(true)
        try { await onRemove(data.version) }
        catch (err) {
          toast.error(err instanceof Error ? err.message : "Could not remove the recurring schedule.")
          setConflict(err instanceof ApiError && err.status === 409)
        } finally { setSaving(false) }
      }}>Remove recurring schedule</Button>}
    </details>
    <div className="mt-5 flex gap-3 rounded-2xl bg-info-bg px-4 py-3.5">
      <Bell className="mt-0.5 size-5 shrink-0 text-info-text" aria-hidden="true" />
      <p className="text-[13px] leading-[18px] tracking-[0.1px] text-ink">On home days, staff can clock in from the app or the web without scanning. They can decline location access or turn it off in their settings.</p>
    </div>
    <div className="mt-auto flex flex-wrap justify-end gap-3 pt-8">
      <Button variant="outline" size="lg" className="h-12" onClick={onCancel}>Cancel</Button>
      <Button size="lg" className="h-12 shadow-action"
        disabled={saving || (!conflict && !dirty)} onClick={conflict ? reload : save}>
        {conflict ? "Reload changes" : saving ? "Saving…" : "Save schedule"}
      </Button>
    </div>
  </fieldset>
}
