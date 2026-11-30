"use client"

import { useEffect, useId, useState } from "react"
import { toast } from "sonner"
import { CalendarClock, RefreshCw, UsersRound, UserCheck } from "lucide-react"
import { format, parseISO } from "date-fns"

import { ExportOptions } from "@/components/export-menu"
import { RequireRole } from "@/components/require-role"
import { TrafficDateControl } from "@/components/traffic-date-control"
import { TrafficHandover } from "@/components/traffic-handover"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { DataTable, type ColumnDef } from "@/components/ui/data-table"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { MetricsGrid } from "@/components/ui/metric-card"
import { PageHeader } from "@/components/ui/page-header"
import { SearchInput } from "@/components/ui/search-input"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { StatusBadge } from "@/components/ui/status-badge"
import { api } from "@/lib/api"
import { downloadTrafficReport, initialTrafficReportRange } from "@/lib/traffic-reports"
import { formatDate, formatTime, getInitials } from "@/lib/utils"
import type { StaffLocation, TrafficCoverage, TrafficEmployee } from "@/lib/types"

const locationLabels: Record<StaffLocation, string> = {
  office: "Office",
  home: "Working from home",
  off_site: "Off-site",
  client_program: "Client program",
  off: "Off duty",
}

const columns: ColumnDef<TrafficEmployee>[] = [
  {
    key: "name",
    header: "Employee",
    render: (row) => (
      <div className="flex min-w-44 items-center gap-3">
        <div className="flex size-8 shrink-0 items-center justify-center rounded-full bg-primary/10 text-xs font-semibold text-primary">
          {getInitials(row.name)}
        </div>
        <div className="flex flex-col">
          <span className="font-medium text-foreground">{row.name}</span>
          <span className="text-xs text-muted-foreground">{row.agency}</span>
        </div>
      </div>
    ),
  },
  { key: "planned", header: "Scheduled", render: (row) => row.planned },
  {
    key: "location",
    header: "Recorded location",
    render: (row) => row.clock_in
      ? <Badge variant="outline" className={row.location === "On-site"
          ? "border-emerald-200 bg-emerald-50 text-emerald-700"
          : "border-amber-200 bg-amber-50 text-amber-700"
        }>{row.location}</Badge>
      : <span className="text-muted-foreground">{row.location}</span>,
  },
  { key: "clock_in", header: "Clock in", className: "whitespace-nowrap", headerClassName: "whitespace-nowrap", render: (row) => formatTime(row.clock_in) },
  { key: "clock_out", header: "Clock out", className: "whitespace-nowrap", headerClassName: "whitespace-nowrap", render: (row) => formatTime(row.clock_out) },
  {
    key: "status",
    header: "Status",
    className: "whitespace-nowrap",
    render: (row) => row.clock_in ? <StatusBadge status={row.status ?? "present"} variant="pill" /> : "—",
  },
  {
    key: "schedule_check",
    header: "Schedule check",
    render: ({ work_day, schedule_check }) => work_day.reconciled_location
      ? (
        <Badge variant="secondary" title={work_day.reconciliation_note ?? undefined}>
          {schedule_check ?? locationLabels[work_day.reconciled_location]}
        </Badge>
      )
      : <span className="text-muted-foreground">{schedule_check ?? "—"}</span>,
  },
]

export default function TrafficPage() {
  return (
    <RequireRole allowed={["traffic"]} allow={(profile) => !!profile.traffic_coverage}>
      {(profile) => <TrafficPageContent coverage={profile.traffic_coverage} canDelegate={profile.role === "traffic"} />}
    </RequireRole>
  )
}

function TrafficPageContent({ coverage, canDelegate }: { coverage?: TrafficCoverage | null; canDelegate: boolean }) {
  const [date, setDate] = useState(() => coverage ? parseISO(new Date().toISOString().slice(0, 10)) : new Date())
  const [search, setSearch] = useState("")
  const [result, setResult] = useState<{ day: string; employees: TrafficEmployee[] } | null>(null)
  const [error, setError] = useState("")
  const [refresh, setRefresh] = useState(0)
  const day = format(date, "yyyy-MM-dd")
  useEffect(() => {
    let current = true
    api.trafficDay(day).then((data) => {
      if (current) setResult(data)
    }).catch((err: Error) => {
      if (current) setError(err.message || "Unable to load attendance.")
    })
    return () => { current = false }
  }, [day, refresh])
  const employees = result?.day === day ? result.employees : []
  const loading = !error && result?.day !== day
  const query = search.trim().toLowerCase()
  const filtered = employees.filter((row) => row.name.toLowerCase().includes(query))

  function reload() {
    setError("")
    setRefresh((n) => n + 1)
  }
  return (
    <div className="space-y-6">
      <PageHeader
        title="Traffic"
        description="Assign work locations and reconcile attendance for Interactive Digital."
        className="flex-col items-start gap-3 sm:flex-row sm:items-center"
      >
        {canDelegate && <TrafficHandover />}
        <TrafficReportExport coverage={coverage} />
      </PageHeader>
      {coverage && (
        <p className="text-sm text-muted-foreground">
          You’re covering Traffic from {formatDate(coverage.start_date)} to {formatDate(coverage.end_date)}.
        </p>
      )}
      <MetricsGrid
        className="lg:grid-cols-3"
        isLoading={loading}
        metrics={[
          { title: "Clocked in", value: employees.filter((row) => row.clock_in).length, icon: UserCheck, tone: "hero" },
          { title: "Open shifts", value: employees.filter((row) => row.clock_in && !row.clock_out).length, icon: CalendarClock },
          { title: "Employees", value: employees.length, icon: UsersRound },
        ]}
      />
      <div className="flex flex-wrap items-center gap-3">
        <SearchInput
          inputId="traffic-search"
          containerClassName="w-full flex-none sm:w-auto sm:flex-1"
          placeholder="Search by employee name…"
          aria-label="Search by employee name"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
        />
        <TrafficDateControl label="Attendance date" date={date} coverage={coverage} onChange={(next) => {
          setError("")
          setDate(next)
        }} />
        <Button variant="outline" onClick={reload}><RefreshCw />Refresh</Button>
      </div>
      {error ? <p role="alert" className="text-sm text-destructive">{error}</p> :
        <DataTable
          data={filtered}
          columns={[...columns, {
            key: "edit",
            header: "Actions",
            align: "right",
            render: (row) => <WorkDayEditor key={row.id} employee={row} day={day} onSaved={reload} />,
          }]}
          isLoading={loading}
          pagination
          pageSize={20}
          emptyMessage="No employees matching your criteria."
        />
      }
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
      <DialogTrigger render={<Button variant="outline" size="sm" aria-label={`Edit work day for ${employee.name}`} />}>
        Edit day
      </DialogTrigger>
      <DialogContent className="max-h-[90svh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{employee.name}</DialogTitle>
          <DialogDescription>{day} · Recorded location: {employee.location}</DialogDescription>
        </DialogHeader>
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
