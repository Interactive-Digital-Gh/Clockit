import { parseISO, startOfWeek } from "date-fns"

import { api } from "@/lib/api"
import { downloadBlob } from "@/lib/export-utils"
import type { TrafficCoverage } from "@/lib/types"

export function initialTrafficReportRange(coverage?: TrafficCoverage | null) {
  const now = new Date()
  return {
    start: coverage ? parseISO(coverage.start_date) : startOfWeek(now, { weekStartsOn: 1 }),
    end: coverage ? parseISO(now.toISOString().slice(0, 10)) : now,
  }
}

export async function downloadTrafficReport(from: string, through: string, kind: "pdf" | "csv") {
  const blob = await api.trafficReport(from, through, kind)
  downloadBlob(blob, `ID-Work-Planning-${from}-${through}.${kind}`)
}
