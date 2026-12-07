"use client"

import { useEffect } from "react"
import { useRouter } from "next/navigation"
import { OverviewView } from "@/components/overview-view"
import { StaffTodayView } from "@/components/staff-today-view"
import { TodayView } from "@/components/today-view"
import { useProfile } from "@/hooks/use-profile"
import { ADMIN_ROLES } from "@/lib/types"

export default function OverviewPage() {
  const router = useRouter()
  const { profile, isLoading: profileLoading } = useProfile()

  // Admins get the Overview snapshot, front desk gets the building's Today,
  // and staff get their own Today.
  useEffect(() => {
    if (profileLoading || !profile) return
    if (profile.role === "traffic") router.replace("/dashboard/traffic")
  }, [profile, profileLoading, router])

  if (profileLoading || !profile) return null
  if (profile.role === "front_desk") return <TodayView />
  // Don't fetch admin metrics while redirecting the Traffic manager away.
  if (profile.role === "traffic") return null
  if (!ADMIN_ROLES.includes(profile.role)) return <StaffTodayView />

  return <OverviewView />
}
