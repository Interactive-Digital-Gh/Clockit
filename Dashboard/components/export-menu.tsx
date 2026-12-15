"use client"

import { ArrowUpRight, FileSpreadsheet, File, FileText } from "lucide-react"
import { toast } from "sonner"

import { Button } from "@/components/ui/button"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { startTelemetryAction } from "@/lib/client-diagnostics"
import { exportAttendanceReport } from "@/lib/export-utils"
import type { AttendanceRecord, Employee, PublicHolidays } from "@/lib/types"

interface ExportMenuProps {
  employees?: Employee[]
  records: AttendanceRecord[]
  dateRange?: { start: Date; end: Date }
  holidays?: PublicHolidays
  filenamePrefix?: string
  /** "default" is the solid brand button, for a page whose main action is exporting. */
  variant?: "outline" | "default"
  size?: "default" | "lg"
}

type ExportFormat = "csv" | "excel" | "pdf"

const exportOptions = {
  excel: { label: "Excel", icon: FileSpreadsheet, color: "text-green-600" },
  pdf: { label: "PDF", icon: File, color: "text-red-600" },
  csv: { label: "CSV", icon: FileText, color: "text-muted-foreground" },
}

export function ExportMenu({ records, employees, dateRange, holidays, filenamePrefix = "attendance_report", variant, size }: ExportMenuProps) {
  const handleExport = async (exportFormat: ExportFormat) => {
    if (records.length === 0 && !employees?.length) {
      toast.error("No data to export", { description: "Adjust your filters to include some records." })
      return
    }

    const ext = exportFormat === "excel" ? "xlsx" : exportFormat
    const dateSuffix = dateRange
      ? `${dateRange.start.toISOString().split("T")[0]}_to_${dateRange.end.toISOString().split("T")[0]}`
      : new Date().toISOString().split("T")[0]

    const done = startTelemetryAction(`export_${exportFormat}`)
    try {
      await exportAttendanceReport(records, {
        format: exportFormat,
        filename: `${filenamePrefix}_${dateSuffix}.${ext}`,
        dateRange,
        employees,
        holidays,
      })
      done()
      toast.success("Report exported", { description: `Your ${exportFormat.toUpperCase()} file has been downloaded.` })
    } catch (error) {
      done(error)
      toast.error("Export failed", { description: error instanceof Error ? error.message : "Please try again." })
    }
  }

  return <ExportOptions formats={["pdf", "excel", "csv"]} onExport={handleExport} variant={variant} size={size} />
}

export function ExportOptions<Format extends ExportFormat>({
  formats,
  onExport,
  disabled,
  variant = "outline",
  size = "default",
}: {
  formats: Format[]
  onExport: (format: Format) => void
  disabled?: boolean
  variant?: "outline" | "default"
  size?: "default" | "lg"
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger disabled={disabled} render={<Button variant={variant} size={size} />}>
        <ArrowUpRight className="size-[18px]" />
        Export
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-48">
        {formats.map((format) => {
          const { label, icon: Icon, color } = exportOptions[format]
          return (
            <DropdownMenuItem key={format} onClick={() => onExport(format)} className="gap-2 cursor-pointer">
              <Icon className={`h-4 w-4 ${color}`} />
              <span>Export as {label}</span>
            </DropdownMenuItem>
          )
        })}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
