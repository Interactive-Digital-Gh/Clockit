"use client"

import { useEffect, useState } from "react"
import { differenceInCalendarDays, format } from "date-fns"
import { CalendarCheck, CalendarX, Clock, LogIn } from "lucide-react"
import { toast } from "sonner"

import { ExportOptions } from "@/components/export-menu"
import { TrafficDateControl } from "@/components/traffic-date-control"
import { DataTable, type ColumnDef } from "@/components/ui/data-table"
import { MetricsGrid } from "@/components/ui/metric-card"
import { PageHeader } from "@/components/ui/page-header"
import { api } from "@/lib/api"
import { downloadTrafficReport, initialTrafficReportRange } from "@/lib/traffic-reports"
import { formatHours } from "@/lib/utils"
import type { TrafficCoverage, TrafficReportEmployee, TrafficReportSummary } from "@/lib/types"

const columns: ColumnDef<TrafficReportEmployee>[] = [
  {
    key: "employee",
    header: "Employee",
    render: (row) => (
      <div className="min-w-36">
        <p className="font-medium">{row.name}</p>
        <p className="text-xs text-muted-foreground">{row.agency}</p>
      </div>
    ),
  },
  { key: "on_time", header: "On time", align: "right", render: (row) => row.on_time },
  { key: "late", header: "Late", align: "right", render: (row) => row.late },
  { key: "missing_days", header: "Missing days", align: "right", render: (row) => row.missing_days },
  { key: "total_hours", header: "Hours", align: "right", render: (row) => formatHours(row.total_hours) },
]

type ReportResult = { data: TrafficReportSummary } | { error: string }

export function TrafficReports({ coverage }: { coverage?: TrafficCoverage | null }) {
  const [{ start, end }, setRange] = useState(() => initialTrafficReportRange(coverage))
  const [result, setResult] = useState<{ range: string; value: ReportResult } | null>(null)
  const [exporting, setExporting] = useState(false)
  const from = format(start, "yyyy-MM-dd")
  const through = format(end, "yyyy-MM-dd")
  const range = `${from}/${through}`
  const days = differenceInCalendarDays(end, start) + 1
  const validRange = days >= 1 && days <= 366
  const selected = result?.range === range ? result.value : null
  const report = selected && "data" in selected ? selected.data : null
  const loading = validRange && !selected

  useEffect(() => {
    if (!validRange) return
    let current = true
    api.trafficReportSummary(from, through)
      .then((data) => {
        if (current) setResult({ range, value: { data } })
      })
      .catch((error: unknown) => {
        if (current) {
          setResult({ range, value: { error: error instanceof Error ? error.message : "Unable to load the report." } })
        }
      })
    return () => { current = false }
  }, [from, through, range, validRange])

  async function exportReport(kind: "pdf" | "csv") {
    setExporting(true)
    try {
      await downloadTrafficReport(from, through, kind)
      toast.success("Report exported")
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Unable to download the report.")
    } finally {
      setExporting(false)
    }
  }

  const error = !validRange
    ? "Choose a date range of 1 to 366 days."
    : selected && "error" in selected ? selected.error : null

  return (
    <div className="space-y-6">
      <PageHeader title="Work planning report" description="Attendance and reconciliations for Interactive Digital.">
        <ExportOptions formats={["pdf", "csv"]} disabled={!validRange || exporting} onExport={exportReport} />
      </PageHeader>
      <div className="flex flex-wrap items-center gap-3">
        <div className="flex items-center gap-2">
          <span className="text-sm text-muted-foreground">From</span>
          <TrafficDateControl label="Report start date" date={start} coverage={coverage} onChange={(start) => setRange((current) => ({ ...current, start }))} />
        </div>
        <div className="flex items-center gap-2">
          <span className="text-sm text-muted-foreground">Through</span>
          <TrafficDateControl label="Report end date" date={end} coverage={coverage} onChange={(end) => setRange((current) => ({ ...current, end }))} />
        </div>
      </div>
      {error ? <p role="alert" className="text-sm text-destructive">{error}</p> : (
        <>
          <MetricsGrid
            isLoading={loading}
            metrics={[
              { title: "Staff days clocked in", value: report?.clock_ins ?? 0, icon: LogIn, tone: "hero" },
              { title: "Late arrivals", value: report?.late_arrivals ?? 0, icon: Clock },
              { title: "Missing days", value: report?.missing_days ?? 0, icon: CalendarX },
              { title: "Reconciled days", value: report?.reconciled_days ?? 0, icon: CalendarCheck },
            ]}
          />
          <DataTable
            data={report?.employees ?? []}
            columns={columns}
            isLoading={loading}
            pagination
            pageSize={20}
            emptyMessage="No attendance to report for these dates."
          />
        </>
      )}
    </div>
  )
}
