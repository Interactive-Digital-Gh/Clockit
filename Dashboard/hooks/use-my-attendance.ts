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
    () => Promise.all([api.myToday(), api.myAttendance(limit), api.mySchedule().catch(() => null)]),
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

  const applyClockRecord = React.useCallback((record: AttendanceRecord) => {
    setToday(record)
    setRecords(current => [record, ...current.filter(entry => entry.id !== record.id)].slice(0, limit))
  }, [limit])

  const clockIn = React.useCallback(
    async () => {
      setWorking(true)
      try {
        const record = await api.myClockIn(await getLocation())
        applyClockRecord(record)
        toast.success("Clocked in")
      } catch (error: unknown) {
        toast.error(error instanceof ApiError ? error.message : "Could not clock in — try again.")
      } finally {
        setWorking(false)
      }
    },
    [applyClockRecord]
  )

  const shiftCheckIn = React.useCallback(async () => {
    setWorking(true)
    try {
      applyClockRecord(await api.myClockIn({ ...await getLocation(), shift_check_in: true }))
      toast.success("Shift check-in recorded")
    } catch (error) {
      toast.error(error instanceof ApiError ? error.message : "Could not record your shift check-in.")
    } finally {
      setWorking(false)
    }
  }, [applyClockRecord])

  const clockOut = React.useCallback(async () => {
    setWorking(true)
    try {
      applyClockRecord(await api.myClockOut())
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
  }, [applyClockRecord, refresh])

  function applyLateReason(recordId: string, reason: string) {
    setToday(current => current?.id === recordId ? { ...current, late_reason: reason } : current)
    setRecords(current => current.map(record => record.id === recordId ? { ...record, late_reason: reason } : record))
  }

  function applyWorkLocationNote(recordId: string, note: string | null) {
    setToday(current => current?.id === recordId ? { ...current, work_location_note: note } : current)
    setRecords(current => current.map(record => record.id === recordId ? { ...record, work_location_note: note } : record))
  }

  return { records, today, isLoading, working, now, clockIn, clockOut, shiftCheckIn, applyLateReason, applyWorkLocationNote, plan, modeToday, agency: plan?.agency ?? null }
}
