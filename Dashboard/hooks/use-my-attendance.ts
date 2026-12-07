"use client"

import * as React from "react"
import { toast } from "sonner"

import { api, ApiError } from "@/lib/api"
import { getLocation } from "@/lib/geolocation"
import type { AttendanceRecord, WorkSchedule } from "@/lib/types"

/** The signed-in person's own attendance: today's record, their history, and the two clock actions. */
export function useMyAttendance(limit = 90) {
  const [records, setRecords] = React.useState<AttendanceRecord[]>([])
  const [today, setToday] = React.useState<AttendanceRecord | null>(null)
  const [isLoading, setIsLoading] = React.useState(true)
  const [working, setWorking] = React.useState(false)
  // The clock starts after mount so the server-rendered page carries no time of its own.
  const [now, setNow] = React.useState<Date | null>(null)

  const load = React.useCallback(
    () => Promise.all([api.myToday(), api.myAttendance(limit)]),
    [limit]
  )

  const refresh = React.useCallback(async () => {
    const [todayRecord, history] = await load()
    setToday(todayRecord)
    setRecords(history)
  }, [load])

  React.useEffect(() => {
    let cancelled = false
    load()
      .then(([todayRecord, history]) => {
        if (cancelled) return
        setToday(todayRecord)
        setRecords(history)
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setIsLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [load])

  React.useEffect(() => {
    const tick = () => setNow(new Date())
    const first = setTimeout(tick, 0)
    const id = setInterval(tick, 5000)
    return () => {
      clearTimeout(first)
      clearInterval(id)
    }
  }, [])

  /** `shareLocation: false` sends nothing about where the person is — the promise made on a home day. */
  const clockIn = React.useCallback(
    async ({ shareLocation = true }: { shareLocation?: boolean } = {}) => {
      setWorking(true)
      try {
        await api.myClockIn(shareLocation ? await getLocation() : {})
        await refresh()
        toast.success("Clocked in")
      } catch (error: unknown) {
        toast.error(error instanceof ApiError ? error.message : "Could not clock in — try again.")
      } finally {
        setWorking(false)
      }
    },
    [refresh]
  )

  const clockOut = React.useCallback(async () => {
    setWorking(true)
    try {
      await api.myClockOut()
      await refresh()
      toast.success("Clocked out")
    } catch (error: unknown) {
      if (error instanceof ApiError && error.status === 409) {
        toast.info("Already clocked out — refreshing.")
        await refresh()
      } else {
        toast.error(error instanceof ApiError ? error.message : "Could not clock out — try again.")
      }
    } finally {
      setWorking(false)
    }
  }, [refresh])

  // The schedule and agency ride along on the person's own records; the latest one will do.
  const employee = (today ?? records[0])?.employee ?? null
  const schedule: WorkSchedule | null = today?.employee?.work_schedule ?? records[0]?.employee?.work_schedule ?? null

  return { records, today, isLoading, working, now, clockIn, clockOut, schedule, agency: employee?.agency?.name ?? null }
}
