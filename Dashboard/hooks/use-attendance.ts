"use client"

import * as React from "react"
import { api } from "@/lib/api"
import type { AttendanceRecord, Employee } from "@/lib/types"

/** Attendance for an inclusive YYYY-MM-DD range; optionally re-fetched on an interval. */
export function useAttendanceRange(dateFrom: string, dateTo: string, pollMs?: number) {
  const [state, setState] = React.useState<{ key: string; records: AttendanceRecord[] | null } | null>(null)
  const [refreshCount, refresh] = React.useReducer((count: number) => count + 1, 0)
  const key = `${dateFrom}:${dateTo}`

  React.useEffect(() => {
    let cancelled = false
    const load = () =>
      api
        .attendance({ date_from: dateFrom, date_to: dateTo, limit: 10000 })
        .then((records) => {
          if (!cancelled) setState({ key, records })
        })
        .catch(() => {
          // Keep the last successful result for this range when a refresh fails.
          if (!cancelled) setState((prev) => prev?.key === key ? prev : { key, records: null })
        })
    load()
    const timer = pollMs ? setInterval(load, pollMs) : undefined
    return () => {
      cancelled = true
      if (timer) clearInterval(timer)
    }
  }, [dateFrom, dateTo, key, pollMs, refreshCount])

  const isLoading = state?.key !== key
  return { records: isLoading ? [] : state.records ?? [], isLoading, isError: !isLoading && state.records === null, refresh }
}

export function useEmployees(enabled = true) {
  const [employees, setEmployees] = React.useState<Employee[]>([])
  const [isLoading, setIsLoading] = React.useState(true)
  const [isError, setIsError] = React.useState(false)

  React.useEffect(() => {
    if (!enabled) return
    let cancelled = false
    api
      .employees()
      .then((data) => {
        if (!cancelled) {
          setEmployees(data)
          setIsError(false)
        }
      })
      .catch(() => {
        if (!cancelled) setIsError(true)
      })
      .finally(() => {
        if (!cancelled) setIsLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [enabled])

  return { employees, isLoading, isError }
}
