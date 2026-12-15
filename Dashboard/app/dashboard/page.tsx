"use client"

import { redirect } from "next/navigation"
import { ProfileLoadError } from "@/components/profile-load-error"
import { OverviewView } from "@/components/overview-view"
import { TodayView } from "@/components/today-view"
import { useProfile } from "@/hooks/use-profile"
import { EMPTY_PUBLIC_HOLIDAYS } from "@/lib/report-locations"
import { ADMIN_ROLES } from "@/lib/types"

export default function OverviewPage() {
  const { profile, isLoading: profileLoading, retry } = useProfile()

  if (profileLoading) return null
  if (!profile) return <ProfileLoadError onRetry={retry} />
  if (profile.role === "front_desk") return <TodayView holidays={profile.public_holidays ?? EMPTY_PUBLIC_HOLIDAYS} />
  if (!ADMIN_ROLES.includes(profile.role)) redirect("/dashboard/today")

  return <OverviewView />
}
