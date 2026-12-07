"use client"

import { useCallback, useEffect, useState } from "react"

import { api } from "@/lib/api"
import type { TrafficEmployee } from "@/lib/types"

type ByDay = Record<string, TrafficEmployee[] | null>

/**
 * The Traffic roster for several days at once (YYYY-MM-DD keys). A day that
 * cannot be loaded, such as one outside a handover, comes back as null.
 */
export function useTrafficDays(days: string[]) {
  const key = days.join(",")
  const [state, setState] = useState<{ key: string; byDay: ByDay } | null>(null)
  const [refresh, setRefresh] = useState(0)

  useEffect(() => {
    let current = true
    const list = key.split(",")
    Promise.all(list.map((day) => api.trafficDay(day).then((result) => result.employees).catch(() => null))).then((results) => {
      if (current) setState({ key, byDay: Object.fromEntries(list.map((day, index) => [day, results[index]])) })
    })
    return () => {
      current = false
    }
  }, [key, refresh])

  const reload = useCallback(() => setRefresh((n) => n + 1), [])
  const loading = state?.key !== key
  const byDay: ByDay = state && !loading ? state.byDay : {}
  return { byDay, loading, reload }
}
