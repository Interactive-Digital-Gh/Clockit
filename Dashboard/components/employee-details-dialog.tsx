"use client"

import { format, parseISO } from "date-fns"
import { Building2, CalendarDays, Loader2, Mail, Pencil, X } from "lucide-react"
import { useState } from "react"
import { toast } from "sonner"

import { workLabels } from "@/components/schedule-editor"
import { SetPasswordButton } from "@/components/set-password-button"
import { Button } from "@/components/ui/button"
import { DialogClose, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { InitialsAvatar, TonePill } from "@/components/ui/section-card"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { api, ApiError } from "@/lib/api"
import type { Agency, Employee } from "@/lib/types"
import { cn } from "@/lib/utils"

const UNASSIGNED = "unassigned"

interface Props {
  employee: Employee
  agencies: Agency[]
  savingAgency: boolean
  canSetPasswords: boolean
  onAgencyChange: (agencyId: string | null) => void
  onEditSchedule: () => void
}

export function EmployeeDetailsDialog({ employee, agencies, savingAgency, canSetPasswords, onAgencyChange, onEditSchedule }: Props) {
  const [sending, setSending] = useState(false)
  const schedule = employee.work_schedule
  const hasDates = Object.values(employee.assignments ?? {}).some(Boolean)
  const scheduleType = schedule
    ? schedule.pattern === "monthly" ? "Monthly" : schedule.weeks.length === 1 ? "Weekly" : `Every ${schedule.weeks.length} weeks`
    : hasDates ? "Specific dates" : "Not set"
  const identity = [employee.job_title, employee.emp_id].filter(Boolean).join(" · ")
  const accountStatus = employee.temporary_account_status
  const accountLabel = accountStatus && { pending: "Awaiting setup", active: "Active", expired: "Expired", disabled: "Disabled" }[accountStatus]

  async function resendInvitation() {
    setSending(true)
    try {
      const result = await api.resendTemporaryStaffInvitation(employee.id)
      if (result.invitation_sent) toast.success("New invitation sent. The previous invitation has expired.")
      else toast.error("The invitation email could not be sent. Try again.")
    } catch (cause) {
      toast.error(cause instanceof ApiError ? cause.message : "Could not resend the invitation.")
    } finally {
      setSending(false)
    }
  }

  return (
    <DialogContent showCloseButton={false} className="block max-h-[calc(100dvh-1.5rem)] overflow-y-auto overscroll-contain rounded-[28px] bg-card p-0 text-ink shadow-2xl ring-line transition-none sm:max-w-[500px]">
      <DialogHeader className="surface-ink relative gap-0 rounded-t-[27px] px-5 py-5 text-white sm:px-6 sm:py-6">
        <div className="flex items-center gap-3.5 pr-10">
          <InitialsAvatar name={employee.name} className="size-13 border border-white/35 bg-white/15 text-lg text-white" />
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
              <DialogTitle className="min-w-0 text-2xl leading-7 font-semibold tracking-tight [overflow-wrap:anywhere]">{employee.name}</DialogTitle>
              <TonePill tone={employee.is_active ? "success" : "neutral"}>
                <span className="sr-only">Employment status: </span>{employee.is_active ? "Active" : "Inactive"}
              </TonePill>
            </div>
            <DialogDescription className={cn("mt-1 text-sm text-white/85 [overflow-wrap:anywhere]", !identity && "sr-only")}>
              {identity || "Employee details"}
            </DialogDescription>
          </div>
        </div>
        {employee.email && (
          <a href={`mailto:${employee.email}`} className="mt-4 flex w-fit max-w-full items-center gap-2 rounded text-sm text-white/90 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-white">
            <Mail aria-hidden="true" className="size-4 shrink-0" />
            <span className="min-w-0 [overflow-wrap:anywhere]">{employee.email}</span>
          </a>
        )}
        <DialogClose aria-label="Close" className="absolute top-3 right-3 grid size-10 place-items-center rounded-full text-white/85 outline-none hover:bg-white/15 focus-visible:ring-2 focus-visible:ring-white">
          <X aria-hidden="true" className="size-[18px]" />
        </DialogClose>
      </DialogHeader>

      <div className="space-y-5 p-5 sm:p-6">
        <div>
          <div className="mb-2 flex items-baseline justify-between gap-2">
            <label id="employee-agency-label" htmlFor="employee-agency" className="text-sm font-semibold">Agency</label>
            <span role="status" className="text-xs text-ink-tertiary">{savingAgency ? "Saving…" : "Saves automatically"}</span>
          </div>
          <Select value={employee.agency_id ?? UNASSIGNED} disabled={savingAgency}
            onValueChange={(value) => { if (value) onAgencyChange(value === UNASSIGNED ? null : value) }}>
            <SelectTrigger id="employee-agency" aria-labelledby="employee-agency-label" className={cn(
              "w-full gap-3 rounded-xl border-line-strong bg-canvas px-3.5 pr-4 text-ink data-[size=default]:h-11",
              !employee.agency_id && "border-warning-solid text-warning-text"
            )}>
              {savingAgency ? <Loader2 aria-hidden="true" className="size-[18px] animate-spin text-brand" />
                : <Building2 aria-hidden="true" className="size-[18px] text-ink-secondary" />}
              <SelectValue className="min-w-0">{() => <span className="truncate">
                {employee.agency?.name ?? agencies.find((a) => a.id === employee.agency_id)?.name ?? "Unassigned"}
              </span>}</SelectValue>
            </SelectTrigger>
            <SelectContent alignItemWithTrigger={false}>
              <SelectItem value={UNASSIGNED}>Unassigned</SelectItem>
              {agencies.map((agency) => <SelectItem key={agency.id} value={agency.id}>{agency.name}</SelectItem>)}
            </SelectContent>
          </Select>
        </div>

        <section aria-labelledby="employee-schedule-title" className="grid gap-x-3 gap-y-4 rounded-[20px] border border-line bg-card p-4 min-[480px]:grid-cols-[minmax(0,1fr)_auto]">
          <div className="flex items-center gap-2.5">
            <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-brand-subtle text-brand">
              <CalendarDays aria-hidden="true" className="size-[18px]" />
            </span>
            <h3 id="employee-schedule-title" className="text-base font-semibold">Work schedule</h3>
          </div>
          <dl className="grid grid-cols-2 gap-4 border-t border-line pt-3.5 min-[480px]:col-span-2">
            <div>
              <dt className="text-xs text-ink-tertiary">Today</dt>
              <dd className="mt-1 text-sm font-medium">{employee.expected_work_mode ? workLabels[employee.expected_work_mode] : "Not set"}</dd>
            </div>
            <div>
              <dt className="text-xs text-ink-tertiary">Schedule type</dt>
              <dd className="mt-1 text-sm font-medium">{scheduleType}</dd>
              {schedule && <dd className="text-xs text-ink-secondary">From {format(parseISO(schedule.starts_on), "d MMM yyyy")}</dd>}
            </div>
          </dl>
          <Button onClick={onEditSchedule} className="btn-action min-[480px]:col-start-2 min-[480px]:row-start-1">
            <Pencil aria-hidden="true" />{schedule || hasDates ? "Edit schedule" : "Set schedule"}
          </Button>
        </section>

        {accountStatus && employee.temporary_access_ends_on && (
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line pt-4">
            <div>
              <p className="text-sm font-semibold">Temporary account · {accountLabel}</p>
              <p className="mt-1 text-sm text-ink-secondary">
                {employee.employment_type} · Last day of access {format(parseISO(employee.temporary_access_ends_on), "d MMM yyyy")}
              </p>
            </div>
            {accountStatus === "pending" && (
              <Button variant="outline" disabled={sending} onClick={resendInvitation}>
                {sending ? "Sending…" : "Resend invitation"}
              </Button>
            )}
          </div>
        )}
        {canSetPasswords && !accountStatus && (
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line pt-4">
            <span className="text-sm font-medium">Mobile password</span>
            {employee.email && employee.is_active ? (
              <SetPasswordButton
                email={employee.email} label="Set password" maxLength={256}
                description={<>Set or reset the password <b>{employee.email}</b> uses to sign in to the Clockit mobile app.</>}
                onSave={(password) => api.setEmployeePassword(employee.id, password)}
              />
            ) : <span className="text-sm text-ink-tertiary">{employee.is_active ? "No email on file" : "Inactive"}</span>}
          </div>
        )}
      </div>
    </DialogContent>
  )
}
