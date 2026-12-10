"use client"

import * as React from "react"
import { api } from "@/lib/api"
import type { Profile } from "@/lib/types"

export function useProfile() {
  const [profile, setProfile] = React.useState<Profile | null>(null)
  const [isLoading, setIsLoading] = React.useState(true)
  /** The profile request itself failed (network, server error) — not "no access". */
  const [failed, setFailed] = React.useState(false)
  const [attempt, setAttempt] = React.useState(0)

  React.useEffect(() => {
    let cancelled = false

    api
      .me()
      .then((data) => {
        if (cancelled) return
        setProfile(data)
        setFailed(false)
      })
      .catch(() => {
        if (cancelled) return
        setProfile(null)
        setFailed(true)
      })
      .finally(() => {
        if (!cancelled) setIsLoading(false)
      })

    return () => {
      cancelled = true
    }
  }, [attempt])

  const retry = React.useCallback(() => {
    setIsLoading(true)
    setAttempt((n) => n + 1)
  }, [])

  return { profile, isLoading, failed, retry }
}
