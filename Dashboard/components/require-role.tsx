"use client"

import { ShieldAlert } from "lucide-react"
import { ProfileLoadError } from "@/components/profile-load-error"
import { useProfile } from "@/hooks/use-profile"
import type { Profile, Role } from "@/lib/types"

export function RequireRole({ allowed, allow, children }: {
  allowed: Role[]
  allow?: (profile: Profile) => boolean
  children: React.ReactNode | ((profile: Profile) => React.ReactNode)
}) {
  const { profile, isLoading, failed, retry } = useProfile()

  if (isLoading) return null
  if (failed) return <ProfileLoadError onRetry={retry} />

  if (!profile || (!allowed.includes(profile.role) && !allow?.(profile))) {
    return (
      <div className="flex flex-col items-center justify-center gap-3 py-24 text-center">
        <ShieldAlert className="h-10 w-10 text-muted-foreground" />
        <div>
          <p className="font-medium text-foreground">You don&apos;t have access to this page</p>
          <p className="text-sm text-muted-foreground">Contact an admin if you think this is a mistake.</p>
        </div>
      </div>
    )
  }

  return <>{typeof children === "function" ? children(profile) : children}</>
}
