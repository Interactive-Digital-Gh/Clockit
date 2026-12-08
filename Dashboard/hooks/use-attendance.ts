"use client"

import * as React from "react"
import { api } from "@/lib/api"
import type { AttendanceRecord, Employee } from "@/lib/types"

/** Attendance for an inclusive YYYY-MM-DD range; optionally re-fetched on an interval. */
export function useAttendanceRange(dateFrom: string, dateTo: string, pollMs?: number) {
  const [state, setState] = React.useState<{ key: string; records: AttendanceRecord[] } | null>(null)
  const key = `${dateFrom}:${dateTo}`

  React.useEffect(() => {
    let cancelled = false
    const load = () =>
      api
        .attendance({ date_from: dateFrom, date_to: dateTo, limit: 10000 })
        .then((records) => {
          if (!cancelled) setState({ key: `${dateFrom}:${dateTo}`, records })
        })
        .catch(() => {
          // Keep whatever is on screen; a failed poll shouldn't blank the page.
          if (!cancelled) setState((prev) => prev ?? { key: `${dateFrom}:${dateTo}`, records: [] })
        })
    load()
    const timer = pollMs ? setInterval(load, pollMs) : undefined
    return () => {
      cancelled = true
      if (timer) clearInterval(timer)
    }
  }, [dateFrom, dateTo, pollMs])

  const isLoading = state?.key !== key
  return { records: isLoading ? [] : state.records, isLoading }
}

export function useEmployees(enabled = true) {
  const [employees, setEmployees] = React.useState<Employee[]>([])
  const [isLoading, setIsLoading] = React.useState(true)

  React.useEffect(() => {
    if (!enabled) return
    let cancelled = false
    api
      .employees()
      .then((data) => {
        if (!cancelled) setEmployees(data)
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setIsLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [enabled])

  return { employees, isLoading }
}
