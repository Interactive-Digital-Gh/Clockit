"use client"

import { useId, useState, type FormEvent } from "react"
import { LogIn } from "lucide-react"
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

const REASON_LIMIT = 500
const fieldClassName = "w-full rounded-lg border border-line-strong bg-card px-3 py-2 text-base text-ink focus-visible:outline-2 focus-visible:outline-ring sm:text-sm"

export function EmployeeClockInDialog({ employees, selectedId, onClockIn }: {
  employees: Employee[]
  selectedId: string | null
  onClockIn: (employeeId: string) => void
}) {
  const fieldId = useId()
  const [open, setOpen] = useState(false)
  const [employeeId, setEmployeeId] = useState("")
  const [reason, setReason] = useState("")
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState("")
  const roster = activeRoster(employees)
  const employee = roster.find((person) => person.id === employeeId)
  const canSubmit = !!employee && !!reason.trim() && !submitting

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!canSubmit || !employee) return
    setSubmitting(true)
    setError("")
    try {
      await api.clockInEmployee(employee.id, reason.trim())
      toast.success(`${employee.name} is clocked in.`)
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
        setEmployeeId(roster.some((person) => person.id === selectedId) ? selectedId ?? "" : "")
        setReason("")
        setError("")
      }
      setOpen(next)
    }}>
      <DialogTrigger render={<Button size="lg" disabled={roster.length === 0} />}>
        <LogIn aria-hidden="true" />
        Clock in employee
      </DialogTrigger>
      <DialogContent showCloseButton={false}>
        <DialogHeader>
          <DialogTitle>Clock in employee</DialogTitle>
          <DialogDescription>Clockit records the current time and saves your reason with the session.</DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} className="grid gap-4">
          <div className="grid gap-2">
            <Label htmlFor={`${fieldId}-employee`}>Employee</Label>
            <select
              id={`${fieldId}-employee`}
              className={fieldClassName}
              value={employeeId}
              onChange={(event) => {
                setEmployeeId(event.target.value)
                setError("")
              }}
              required
              disabled={submitting}
            >
              <option value="" disabled>Select an employee</option>
              {roster.map((person) => (
                <option key={person.id} value={person.id}>
                  {[person.name, person.email ?? person.emp_id ?? person.agency?.name].filter(Boolean).join(" · ")}
                </option>
              ))}
            </select>
          </div>
          <div className="grid gap-2">
            <Label htmlFor={`${fieldId}-reason`}>Reason (required)</Label>
            <textarea
              id={`${fieldId}-reason`}
              className={fieldClassName}
              placeholder="Describe what prevented the employee from clocking in."
              rows={3}
              maxLength={REASON_LIMIT}
              value={reason}
              onChange={(event) => setReason(event.target.value)}
              required
              disabled={submitting}
            />
          </div>
          {error && <p role="alert" className="text-sm text-danger-text">{error}</p>}
          <DialogFooter>
            <DialogClose render={<Button type="button" variant="outline" disabled={submitting} />}>Cancel</DialogClose>
            <Button type="submit" disabled={!canSubmit}>{submitting ? "Clocking in…" : "Clock in"}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
