"use client"

import { useEffect, useMemo, useState } from "react"
import { startOfMonth } from "date-fns"
import { MoreHorizontal, UsersRound } from "lucide-react"
import { toast } from "sonner"

import { PageHeader } from "@/components/ui/page-header"
import { SearchInput } from "@/components/ui/search-input"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { FilterChip, Pager, PersonCell, SectionCard, SectionHeader, TonePill, type Tone } from "@/components/ui/section-card"
import { AgencyPill } from "@/components/agency-pill"
import { EmployeeSchedule } from "@/components/employee-schedule"
import { RequireRole } from "@/components/require-role"
import { SetPasswordButton } from "@/components/set-password-button"
import { useAttendanceRange } from "@/hooks/use-attendance"
import { api, ApiError } from "@/lib/api"
import { clockOf, dateKey, isExpected, recordsByEmployee, workdaysBetween } from "@/lib/attendance-insights"
import { cn, pluralize } from "@/lib/utils"
import { ADMIN_ROLES, type Agency, type AttendanceRecord, type Employee } from "@/lib/types"

const UNASSIGNED = "unassigned"
const PAGE_SIZE = 9

type Filter = "all" | "active" | "inactive" | "unassigned"

function todayStatus(employee: Employee, record: AttendanceRecord | undefined, todayKey: string): { label: string; tone: Tone } {
  if (record) {
    if (record.clock_out_time) return { label: `Out · ${clockOf(record.clock_out_time)}`, tone: "neutral" }
    return record.status === "late"
      ? { label: `Late · ${clockOf(record.clock_in_time)}`, tone: "warning" }
      : { label: `In · ${clockOf(record.clock_in_time)}`, tone: "success" }
  }
  if (!employee.is_active) return { label: "Inactive", tone: "neutral" }
  if (!isExpected(employee, todayKey)) return { label: "Off today", tone: "info" }
  return { label: "Not in yet", tone: "neutral" }
}

function EmployeesPageContent() {
  const [now] = useState(() => new Date())
  const todayKey = dateKey(now)
  const [employees, setEmployees] = useState<Employee[]>([])
  const [agencies, setAgencies] = useState<Agency[]>([])
  const [isLoading, setIsLoading] = useState(true)
  const [search, setSearch] = useState("")
  const [agencyFilter, setAgencyFilter] = useState("all")
  const [filter, setFilter] = useState<Filter>("all")
  const [page, setPage] = useState(1)
  const [managingId, setManagingId] = useState<string | null>(null)

  const monthStart = startOfMonth(now)
  const { records } = useAttendanceRange(dateKey(monthStart), todayKey)

  useEffect(() => {
    let cancelled = false
    Promise.all([api.employees(), api.agencies()])
      .then(([emps, agencyList]) => {
        if (cancelled) return
        setEmployees(emps)
        setAgencies(agencyList)
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setIsLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [])

  const handleAgencyChange = async (id: string, agencyId: string) => {
    const previous = employees
    const nextAgencyId = agencyId === UNASSIGNED ? null : agencyId
    const nextAgency = agencies.find((a) => a.id === nextAgencyId) ?? null
    setEmployees((prev) => prev.map((e) => (e.id === id ? { ...e, agency_id: nextAgencyId, agency: nextAgency } : e)))
    try {
      await api.updateEmployee(id, { agency_id: nextAgencyId })
      toast.success("Agency updated")
    } catch (error) {
      setEmployees(previous) // revert on failure
      toast.error(error instanceof ApiError ? error.message : "Failed to update agency")
    }
  }

  const byEmployee = useMemo(() => recordsByEmployee(records), [records])
  // Working days so far this month; today only counts once someone has clocked in.
  const monthDays = useMemo(() => workdaysBetween(monthStart, now).map(dateKey), [monthStart, now])

  const monthRate = (employee: Employee): number | null => {
    const mine = byEmployee.get(employee.id)
    let expected = 0
    let present = 0
    for (const key of monthDays) {
      const record = mine?.get(key)
      if (record) {
        expected += 1
        present += 1
      } else if (key !== todayKey && isExpected(employee, key)) {
        expected += 1
      }
    }
    return expected > 0 ? present / expected : null
  }

  const agencyChoices = useMemo<[string, string][]>(
    () => agencies.map((a): [string, string] => [a.id, a.name]).sort((a, b) => a[1].localeCompare(b[1])),
    [agencies]
  )
  const scoped = useMemo(
    () =>
      [...(agencyFilter === "all" ? employees : employees.filter((e) => e.agency_id === agencyFilter))].sort((a, b) =>
        a.name.localeCompare(b.name)
      ),
    [employees, agencyFilter]
  )
  const counts = useMemo(
    () => ({
      all: scoped.length,
      active: scoped.filter((e) => e.is_active).length,
      inactive: scoped.filter((e) => !e.is_active).length,
      unassigned: scoped.filter((e) => !e.agency_id).length,
    }),
    [scoped]
  )
  const visible = useMemo(() => {
    const q = search.trim().toLowerCase()
    return scoped.filter((e) => {
      if (filter === "active" && !e.is_active) return false
      if (filter === "inactive" && e.is_active) return false
      if (filter === "unassigned" && e.agency_id) return false
      return (
        !q ||
        e.name.toLowerCase().includes(q) ||
        (e.emp_id ?? "").toLowerCase().includes(q) ||
        (e.email ?? "").toLowerCase().includes(q)
      )
    })
  }, [scoped, filter, search])

  const pageCount = Math.max(1, Math.ceil(visible.length / PAGE_SIZE))
  const currentPage = Math.min(page, pageCount)
  const pageRows = visible.slice((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE)
  const managing = managingId ? (employees.find((e) => e.id === managingId) ?? null) : null

  const selectFilter = (next: Filter) => {
    setFilter(next)
    setPage(1)
  }

  return (
    <div className="flex flex-col gap-4">
      <PageHeader
        title="Employees"
        description={`${employees.length} ${pluralize(employees.length, "person", "people")} across ${agencies.length} ${pluralize(agencies.length, "agency", "agencies")}`}
        className="pb-1"
      >
        <AgencyPill
          value={agencyFilter}
          onChange={(value) => {
            setAgencyFilter(value)
            setPage(1)
          }}
          agencies={agencyChoices}
        />
        <SearchInput
          inputId="employee-search"
          placeholder="Name or staff ID"
          aria-label="Search employees by name, staff ID or email"
          value={search}
          onChange={(e) => {
            setSearch(e.target.value)
            setPage(1)
          }}
          containerClassName="w-full flex-none sm:w-[280px]"
        />
      </PageHeader>

      <SectionCard>
        <div className="px-6 pt-6">
          <SectionHeader icon={UsersRound} title="All employees" />
          <div className="flex flex-wrap gap-2 pt-4 pb-4">
            <FilterChip active={filter === "all"} onClick={() => selectFilter("all")}>
              All {counts.all}
            </FilterChip>
            <FilterChip active={filter === "active"} onClick={() => selectFilter("active")}>
              Active {counts.active}
            </FilterChip>
            <FilterChip active={filter === "inactive"} onClick={() => selectFilter("inactive")}>
              Inactive {counts.inactive}
            </FilterChip>
            {counts.unassigned > 0 && (
              <FilterChip
                active={filter === "unassigned"}
                onClick={() => selectFilter("unassigned")}
                title="Clock-ins can't be verified as on-site until an agency is assigned"
                className={cn(filter !== "unassigned" && "border-transparent bg-warning-bg text-warning-text hover:border-transparent hover:text-warning-text")}
              >
                No agency {counts.unassigned}
              </FilterChip>
            )}
          </div>
        </div>

        <div className="overflow-x-auto border-t border-line">
          <table className="w-full min-w-[980px] text-left text-sm leading-5">
            <thead>
              <tr className="border-b border-line text-ink-tertiary [&>th]:py-3.5 [&>th]:font-normal">
                <th className="pl-6">Name</th>
                <th>Agency</th>
                <th>Job title</th>
                <th>Today</th>
                <th>This month</th>
                <th className="w-16 pr-6">
                  <span className="sr-only">Manage</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {pageRows.map((employee) => {
                const status = todayStatus(employee, byEmployee.get(employee.id)?.get(todayKey), todayKey)
                const rate = monthRate(employee)
                const pct = rate == null ? null : Math.round(rate * 100)
                return (
                  <tr key={employee.id} className="border-b border-line last:border-0 [&>td]:py-3.5">
                    <td className="max-w-[340px] pl-6">
                      <PersonCell name={employee.name} detail={employee.emp_id ?? employee.email} />
                    </td>
                    <td className={employee.agency ? "text-ink" : "text-warning-text"}>
                      {employee.agency?.name ?? "No agency"}
                    </td>
                    <td className="text-ink">{employee.job_title ?? "—"}</td>
                    <td>
                      <TonePill tone={status.tone} className="tabular-nums">
                        {status.label}
                      </TonePill>
                    </td>
                    <td>
                      {pct == null ? (
                        <span className="text-ink-tertiary">—</span>
                      ) : (
                        <span className="flex items-center gap-3">
                          <span className="h-1.5 w-[200px] max-w-full overflow-hidden rounded-full bg-subtle">
                            <span
                              className={cn("block h-full rounded-full", pct >= 90 ? "bg-brand" : "bg-warning-solid")}
                              style={{ width: `${pct}%` }}
                            />
                          </span>
                          <span className="text-xs leading-4 font-semibold tracking-[0.2px] text-ink tabular-nums">{pct}%</span>
                        </span>
                      )}
                    </td>
                    <td className="pr-6 text-right">
                      <button
                        type="button"
                        aria-label={`Manage ${employee.name}`}
                        onClick={() => setManagingId(employee.id)}
                        className="inline-flex size-8 items-center justify-center rounded-full text-ink-tertiary transition-colors outline-none hover:bg-subtle hover:text-ink focus-visible:ring-3 focus-visible:ring-ring/40"
                      >
                        <MoreHorizontal className="size-5" aria-hidden="true" />
                      </button>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
          {pageRows.length === 0 && (
            <p className="px-6 py-12 text-center text-sm text-ink-tertiary">
              {isLoading ? "Loading employees…" : "No employees found."}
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

      <Dialog open={!!managing} onOpenChange={(open) => !open && setManagingId(null)}>
        <DialogContent>
          {managing && (
            <>
              <DialogHeader>
                <DialogTitle>{managing.name}</DialogTitle>
                <DialogDescription>
                  {[managing.emp_id, managing.job_title, managing.email].filter(Boolean).join(" · ") || "No details on file"}
                </DialogDescription>
              </DialogHeader>
              <dl className="divide-y divide-line text-sm">
                <div className="flex items-center justify-between gap-4 py-3">
                  <dt className="text-ink-secondary">Agency</dt>
                  <dd>
                    <Select
                      value={managing.agency_id ?? UNASSIGNED}
                      onValueChange={(value) => value && handleAgencyChange(managing.id, value)}
                    >
                      <SelectTrigger className={cn("w-48", !managing.agency_id && "border-warning-solid text-warning-text")}>
                        <SelectValue>
                          {() =>
                            managing.agency_id
                              ? (agencies.find((a) => a.id === managing.agency_id)?.name ?? "—")
                              : "Unassigned"
                          }
                        </SelectValue>
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value={UNASSIGNED}>Unassigned</SelectItem>
                        {agencies.map((agency) => (
                          <SelectItem key={agency.id} value={agency.id}>
                            {agency.name}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </dd>
                </div>
                <div className="flex items-center justify-between gap-4 py-3">
                  <dt className="text-ink-secondary">Work schedule</dt>
                  <dd>
                    <EmployeeSchedule
                      employee={managing}
                      onSaved={(updated) =>
                        setEmployees((current) => current.map((e) => (e.id === updated.id ? updated : e)))
                      }
                    />
                  </dd>
                </div>
                <div className="flex items-center justify-between gap-4 py-3">
                  <dt className="text-ink-secondary">Mobile password</dt>
                  <dd>
                    {managing.email && managing.is_active ? (
                      <SetPasswordButton
                        email={managing.email}
                        label="Set password"
                        maxLength={256}
                        description={
                          <>
                            Set or reset the password <b>{managing.email}</b> uses to sign in to the Clockit mobile app.
                          </>
                        }
                        onSave={(password) => api.setEmployeePassword(managing.id, password)}
                      />
                    ) : (
                      <span className="text-ink-tertiary">{managing.is_active ? "No email on file" : "Inactive"}</span>
                    )}
                  </dd>
                </div>
                <div className="flex items-center justify-between gap-4 py-3">
                  <dt className="text-ink-secondary">Status</dt>
                  <dd>
                    <TonePill tone={managing.is_active ? "success" : "neutral"}>
                      {managing.is_active ? "Active" : "Inactive"}
                    </TonePill>
                  </dd>
                </div>
              </dl>
            </>
          )}
        </DialogContent>
      </Dialog>
    </div>
  )
}

export default function EmployeesPage() {
  return (
    <RequireRole allowed={ADMIN_ROLES}>
      <EmployeesPageContent />
    </RequireRole>
  )
}
