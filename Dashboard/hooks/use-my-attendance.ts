"use client"

import * as React from "react"
import { toast } from "sonner"

import { api, ApiError } from "@/lib/api"
import { getLocation } from "@/lib/geolocation"
import { dateKey } from "@/lib/attendance-insights"
import { effectiveMode } from "@/lib/report-locations"
import type { AttendanceRecord, PersonalSchedule } from "@/lib/types"

/** The signed-in person's own attendance: today's record, their history, and the two clock actions. */
export function useMyAttendance(limit = 90) {
  const [records, setRecords] = React.useState<AttendanceRecord[]>([])
  const [today, setToday] = React.useState<AttendanceRecord | null>(null)
  const [plan, setPlan] = React.useState<PersonalSchedule | null>(null)
  const [isLoading, setIsLoading] = React.useState(true)
  const [working, setWorking] = React.useState(false)
  // The clock starts after mount so the server-rendered page carries no time of its own.
  const [now, setNow] = React.useState<Date | null>(null)

  const load = React.useCallback(
    () => Promise.all([api.myToday(), api.myAttendance(limit), api.mySchedule()]),
    [limit]
  )

  const refresh = React.useCallback(async () => {
    const [todayRecord, history, schedule] = await load()
    setToday(todayRecord)
    setRecords(history)
    setPlan(schedule)
  }, [load])

  React.useEffect(() => {
    let cancelled = false
    load()
      .then(([todayRecord, history, schedule]) => {
        if (cancelled) return
        setToday(todayRecord)
        setRecords(history)
        setPlan(schedule)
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

  const modeToday = now ? effectiveMode(plan, dateKey(now)) : undefined

  const clockIn = React.useCallback(
    async () => {
      setWorking(true)
      try {
        const mode = effectiveMode(plan, dateKey(new Date()))
        if (mode === "office") {
          toast.info("Scan the code at reception to clock in.")
          return
        }
        await api.myClockIn(mode === "remote" ? {} : await getLocation())
        await refresh()
        toast.success("Clocked in")
      } catch (error: unknown) {
        toast.error(error instanceof ApiError ? error.message : "Could not clock in — try again.")
      } finally {
        setWorking(false)
      }
    },
    [plan, refresh]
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

  function applyLateReason(recordId: string, reason: string) {
    setToday(current => current?.id === recordId ? { ...current, late_reason: reason } : current)
    setRecords(current => current.map(record => record.id === recordId ? { ...record, late_reason: reason } : record))
  }

  return { records, today, isLoading, working, now, clockIn, clockOut, applyLateReason, plan, modeToday, agency: plan?.agency ?? null }
}
