"use client"

import { useEffect } from "react"
import { useRouter } from "next/navigation"
import { OverviewView } from "@/components/overview-view"
import { TodayView } from "@/components/today-view"
import { useProfile } from "@/hooks/use-profile"
import { ADMIN_ROLES } from "@/lib/types"

export default function OverviewPage() {
  const router = useRouter()
  const { profile, isLoading: profileLoading } = useProfile()

  // Admins get the Overview snapshot and front desk gets Today. Personal-view
  // users land on their own attendance.
  useEffect(() => {
    if (profileLoading || !profile) return
    if (profile.role === "traffic") {
      router.replace("/dashboard/traffic")
    } else if (!ADMIN_ROLES.includes(profile.role) && profile.role !== "front_desk") {
      router.replace("/dashboard/me")
    }
  }, [profile, profileLoading, router])

  if (profileLoading || !profile) return null
  if (profile.role === "front_desk") return <TodayView />
  // Don't fetch admin metrics while redirecting a non-admin away.
  if (!ADMIN_ROLES.includes(profile.role)) return null

  return <OverviewView />
}
