"use client"

import { useId, useMemo, useRef, useState, type FormEvent } from "react"
import { Combobox } from "@base-ui/react/combobox"
import { Check, ChevronDown, ClockPlus, LoaderCircle, LogIn, Search, X } from "lucide-react"
import { toast } from "sonner"

import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog"
import { Label } from "@/components/ui/label"
import { api } from "@/lib/api"
import { activeRoster } from "@/lib/attendance-insights"
import type { Employee } from "@/lib/types"
import { getInitials } from "@/lib/utils"

const REASON_LIMIT = 500
const fieldClassName = "w-full rounded-lg border border-line-strong bg-card text-base transition-shadow focus-within:border-ring focus-within:ring-3 focus-within:ring-ring/15 sm:text-sm"
const controlClassName = "grid size-8 shrink-0 place-items-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:outline-ring"

function employeeDetails(person: Employee) {
  return [person.emp_id, person.email, person.agency?.name].filter(Boolean).join(" · ")
}

function matchesEmployee(person: Employee, query: string) {
  const text = `${person.name} ${employeeDetails(person)}`.toLowerCase()
  return query.toLowerCase().split(/\s+/).every((word) => text.includes(word))
}

function EmployeeOption({ person }: { person: Employee }) {
  const details = employeeDetails(person)
  return (
    <Combobox.Item
      value={person}
      className="flex cursor-pointer items-center gap-3 rounded-md px-3 py-2 text-sm outline-none select-none data-highlighted:bg-accent"
    >
      <span aria-hidden="true" className="grid size-8 shrink-0 place-items-center rounded-full bg-brand-subtle text-xs font-semibold text-brand">
        {getInitials(person.name)}
      </span>
      <span className="grid min-w-0 flex-1 gap-0.5">
        <span className="font-medium wrap-anywhere">{person.name}</span>
        {details && <span className="text-xs text-muted-foreground wrap-anywhere">{details}</span>}
      </span>
      <Combobox.ItemIndicator>
        <Check className="size-4 text-primary" aria-hidden="true" />
      </Combobox.ItemIndicator>
    </Combobox.Item>
  )
}

export function EmployeeClockInDialog({ employees, selectedId, onClockIn }: {
  employees: Employee[]
  selectedId: string | null
  onClockIn: (employeeId: string) => void
}) {
  const fieldId = useId()
  const searchRef = useRef<HTMLInputElement>(null)
  const [open, setOpen] = useState(false)
  const [employeeId, setEmployeeId] = useState<string | null>(null)
  const [query, setQuery] = useState("")
  const [arrival, setArrival] = useState<{ day: string; time: string } | null>(null)
  const [reason, setReason] = useState("")
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState("")
  const roster = useMemo(() => activeRoster(employees), [employees])
  const employee = roster.find((person) => person.id === employeeId) ?? null
  const details = employee && employeeDetails(employee)
  const canSubmit = !!employee && !!reason.trim() && (!arrival || !!arrival.time) && !submitting

  function chooseTime(earlier: boolean) {
    // Keep the Ghana date with the entry so an open dialog can't silently
    // move an arrival to the next day at midnight.
    setArrival(earlier ? { day: new Date().toISOString().slice(0, 10), time: "" } : null)
    setError("")
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!canSubmit || !employee) return
    const clockInTime = arrival ? `${arrival.day}T${arrival.time}:00Z` : undefined
    if (clockInTime && Date.parse(clockInTime) > Date.now()) {
      setError("The clock-in time cannot be in the future. Use Ghana time (GMT).")
      return
    }
    setSubmitting(true)
    setError("")
    try {
      await api.clockInEmployee(employee.id, reason.trim(), clockInTime)
      toast.success(arrival ? `${employee.name} clocked in at ${arrival.time} GMT.` : `${employee.name} is clocked in.`)
      setOpen(false)
      onClockIn(employee.id)
    } catch (error) {
      setError(error instanceof Error && error.message ? error.message : "Couldn’t clock in this employee. Try again.")
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={(next) => {
      if (submitting) return
      if (next) {
        const selected = roster.find((person) => person.id === selectedId)
        setEmployeeId(selected?.id ?? null)
        setQuery(selected?.name ?? "")
        setArrival(null)
        setReason("")
        setError("")
      }
      setOpen(next)
    }}>
      <DialogTrigger render={<Button size="lg" disabled={roster.length === 0} />}>
        <LogIn aria-hidden="true" />
        Clock in employee
      </DialogTrigger>
      <DialogContent
        initialFocus={searchRef}
        className="max-h-[90dvh] gap-6 overflow-y-auto p-5 shadow-xl sm:max-w-[500px] sm:p-6"
      >
        <DialogHeader className="flex-row items-center gap-3 pr-4">
          <span className="grid size-11 shrink-0 place-items-center rounded-lg bg-brand-subtle text-brand">
            <ClockPlus className="size-5" aria-hidden="true" />
          </span>
          <div className="grid gap-1">
            <DialogTitle className="text-lg font-semibold">Clock in employee</DialogTitle>
            <DialogDescription>Record when the employee arrived today.</DialogDescription>
          </div>
        </DialogHeader>
        <form onSubmit={submit} className="grid min-w-0 gap-5">
          <div className="grid min-w-0 gap-2">
            <Label htmlFor={`${fieldId}-employee`}>Employee</Label>
            <Combobox.Root
              items={roster}
              value={employee}
              inputValue={query}
              filter={matchesEmployee}
              itemToStringLabel={(person) => person.name}
              itemToStringValue={(person) => person.id}
              isItemEqualToValue={(person, value) => person.id === value.id}
              onInputValueChange={(text, { reason }) => {
                setQuery(text)
                if (reason === "input-change") {
                  setEmployeeId(null)
                  setError("")
                }
              }}
              onValueChange={(person) => {
                setEmployeeId(person?.id ?? null)
                setError("")
              }}
              autoHighlight
              required
              disabled={submitting}
            >
              <Combobox.InputGroup className={`${fieldClassName} flex h-11 min-w-0 items-center pl-3 pr-1.5`}>
                <Search className="mr-2 size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                <Combobox.Input
                  ref={searchRef}
                  id={`${fieldId}-employee`}
                  aria-describedby={details ? `${fieldId}-details` : undefined}
                  placeholder="Name, staff ID or email"
                  className="h-full min-w-0 flex-1 bg-transparent outline-none placeholder:text-muted-foreground"
                  onFocus={(event) => { if (employee) event.currentTarget.select() }}
                />
                {query && (
                  <Combobox.Clear keepMounted className={controlClassName} aria-label="Clear employee">
                    <X className="size-4" aria-hidden="true" />
                  </Combobox.Clear>
                )}
                <Combobox.Trigger className={controlClassName} aria-label="Show employees">
                  <ChevronDown className="size-4" aria-hidden="true" />
                </Combobox.Trigger>
              </Combobox.InputGroup>
              <Combobox.Portal>
                <Combobox.Positioner sideOffset={6} className="z-60">
                  <Combobox.Popup className="w-(--anchor-width) max-w-(--available-width) rounded-lg border bg-popover text-popover-foreground shadow-lg">
                    <Combobox.Empty>
                      <p className="px-4 py-5 text-center text-sm text-muted-foreground">
                        No employees found. Try another name, ID or email.
                      </p>
                    </Combobox.Empty>
                    <Combobox.List className="max-h-[min(17rem,var(--available-height))] scroll-py-1 overflow-y-auto overscroll-contain p-1 outline-none data-empty:p-0">
                      {(person: Employee) => <EmployeeOption key={person.id} person={person} />}
                    </Combobox.List>
                  </Combobox.Popup>
                </Combobox.Positioner>
              </Combobox.Portal>
            </Combobox.Root>
            {details && <p id={`${fieldId}-details`} className="text-xs text-muted-foreground wrap-anywhere">{details}</p>}
          </div>
          <fieldset disabled={submitting} className="min-w-0">
            <legend className="mb-2 text-sm leading-none font-medium">Clock-in time</legend>
            <div className="grid grid-cols-2 gap-1 rounded-lg bg-muted p-1">
              {[false, true].map((earlier) => (
                <label key={String(earlier)} className="cursor-pointer">
                  <input
                    type="radio"
                    name="clock-in-mode"
                    className="peer sr-only"
                    checked={earlier === !!arrival}
                    onChange={() => chooseTime(earlier)}
                  />
                  <span className="block rounded-md py-2 text-center text-sm font-medium text-muted-foreground peer-checked:bg-card peer-checked:text-primary peer-checked:shadow-sm peer-focus-visible:ring-2 peer-focus-visible:ring-ring">
                    {earlier ? "Earlier today" : "Now"}
                  </span>
                </label>
              ))}
            </div>
            {arrival && (
              <div className="mt-3 flex items-center justify-between gap-3">
                <Label htmlFor={`${fieldId}-time`} className="block leading-5">
                  Arrival time
                  <span className="block text-xs font-normal text-muted-foreground">
                    {new Date(arrival.day).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" })} · Ghana (GMT)
                  </span>
                </Label>
                <input
                  id={`${fieldId}-time`}
                  type="time"
                  step={60}
                  required
                  className={`${fieldClassName} h-11 min-w-0 max-w-40 px-3 tabular-nums outline-none max-[360px]:max-w-32 max-[360px]:px-2`}
                  value={arrival.time}
                  onChange={(event) => {
                    setArrival({ ...arrival, time: event.target.value })
                    setError("")
                  }}
                />
              </div>
            )}
          </fieldset>
          <div className="grid gap-2">
            <div className="flex items-center justify-between">
              <Label htmlFor={`${fieldId}-reason`} className="gap-1">
                Reason <span className="font-normal text-muted-foreground">(required)</span>
              </Label>
              <span className="text-xs text-muted-foreground tabular-nums">{reason.length}/{REASON_LIMIT}</span>
            </div>
            <textarea
              id={`${fieldId}-reason`}
              className={`${fieldClassName} min-h-24 resize-y px-3 py-2.5 outline-none placeholder:text-muted-foreground`}
              placeholder={arrival ? "Explain the missed clock-in and how you verified the arrival time." : "Why couldn’t the employee clock in?"}
              rows={3}
              maxLength={REASON_LIMIT}
              value={reason}
              onChange={(event) => setReason(event.target.value)}
              required
              disabled={submitting}
            />
          </div>
          {error && <p role="alert" className="rounded-lg bg-danger-bg px-3 py-2 text-sm text-danger-text">{error}</p>}
          <DialogFooter className="-mx-5 -mb-5 flex-row justify-end px-5 max-[360px]:[&_button]:px-3 sm:-mx-6 sm:-mb-6 sm:px-6">
            <DialogClose render={<Button type="button" variant="outline" disabled={submitting} />}>Cancel</DialogClose>
            <Button type="submit" disabled={!canSubmit}>
              {submitting ? <LoaderCircle className="animate-spin" aria-hidden="true" /> : <LogIn aria-hidden="true" />}
              {submitting ? "Clocking in…" : arrival?.time ? `Clock in at ${arrival.time}` : "Clock in"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
