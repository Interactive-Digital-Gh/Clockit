"use client"

import { useState } from "react"
import { addWeeks, format, parseISO, startOfWeek } from "date-fns"
import { X } from "lucide-react"
import { toast } from "sonner"

import { ScheduleEditor } from "@/components/schedule-editor"
import { DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { InitialsAvatar, PeriodStepper } from "@/components/ui/section-card"
import { api } from "@/lib/api"
import type { Employee } from "@/lib/types"

function monday(date: Date) {
  return format(startOfWeek(date, { weekStartsOn: 1 }), "yyyy-MM-dd")
}

export function EmployeeSchedule({ employee, onSaved, onClose }: {
  employee: Employee
  onSaved: (value: Employee) => void
  onClose: () => void
}) {
  const [week, setWeek] = useState(() => monday(new Date()))

  async function saved() {
    onClose()
    try { onSaved(await api.employee(employee.id)) }
    catch { toast.error("Schedule saved. Refresh the employee list to see the update.") }
  }
  async function remove(version: string) {
    await api.saveWorkPattern(employee.id, version, null)
    toast.success("Recurring schedule removed")
    await saved()
  }

  return (
    <DialogContent showCloseButton={false} className="block max-h-[calc(100dvh-1.5rem)] overflow-y-auto overscroll-contain rounded-[28px] border border-line bg-card p-5 text-ink shadow-card ring-0 transition-none sm:max-w-[540px] sm:p-6">
      <DialogHeader className="flex-row items-center gap-3.5 border-b border-line pb-5">
        <InitialsAvatar name={employee.name} className="size-[52px]" />
        <div className="min-w-0 flex-1">
          <DialogTitle className="text-xl leading-7 font-semibold tracking-[-0.2px]">
            <span className="sr-only">Work schedule for </span>{employee.name}
          </DialogTitle>
          <DialogDescription className="text-[13px] leading-[18px] text-ink-tertiary">
            Work schedule{employee.agency && ` · ${employee.agency.name}`}
          </DialogDescription>
        </div>
        <button type="button" aria-label="Close schedule" onClick={onClose}
          className="grid size-10 shrink-0 place-items-center rounded-full border border-line bg-canvas outline-none hover:border-line-strong focus-visible:ring-3 focus-visible:ring-ring/40">
          <X aria-hidden="true" className="size-4" />
        </button>
      </DialogHeader>
      <div className="flex flex-wrap items-center justify-between gap-2 pt-4">
        <label htmlFor="employee-schedule-week" className="text-sm font-semibold">Week of</label>
        <PeriodStepper
          onPrevious={() => setWeek(monday(addWeeks(parseISO(week), -1)))}
          onNext={() => setWeek(monday(addWeeks(parseISO(week), 1)))}
          label={<input id="employee-schedule-week" type="date" value={week}
            className="max-w-full rounded bg-transparent text-sm text-ink outline-none focus-visible:ring-2 focus-visible:ring-ring"
            onChange={(e) => { if (e.target.value) setWeek(monday(parseISO(e.target.value))) }} />}
        />
      </div>
      <ScheduleEditor key={week} week={week} employeeId={employee.id} onCancel={onClose}
        placementType={employee.temporary_access_ends_on ? employee.employment_type ?? "Temporary" : undefined}
        onSaved={saved} onRemove={employee.work_schedule ? remove : undefined} />
    </DialogContent>
  )
}
