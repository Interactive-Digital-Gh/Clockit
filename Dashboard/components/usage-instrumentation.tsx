"use client"
import { useEffect } from "react"
import { usePathname } from "next/navigation"
import { emitTelemetry, flushTelemetry, recordPage } from "@/lib/client-diagnostics"

export function UsageInstrumentation() {
  const path = usePathname()
  useEffect(() => {
    recordPage(path)
    let active = 0
    let since = document.visibilityState === "visible" ? performance.now() : null
    const pause = () => {
      if (since !== null) { active += performance.now() - since; since = null }
    }
    const visibility = () => {
      if (document.visibilityState === "hidden") { pause(); void flushTelemetry() }
      else since = performance.now()
    }
    const leave = () => {
      pause()
      emitTelemetry("page_exit", { page: path, duration: active })
      active = 0
      void flushTelemetry()
    }
    document.addEventListener("visibilitychange", visibility)
    window.addEventListener("pagehide", leave)
    return () => {
      document.removeEventListener("visibilitychange", visibility)
      window.removeEventListener("pagehide", leave)
      leave()
    }
  }, [path])
  return null
}
