"use client"

import { Badge } from "@/components/ui/badge"
import { ATTENDANCE_STATUS, type AttendanceStatusKey, cn } from "@/lib/utils"

interface StatusBadgeProps {
  status: string
  className?: string
  variant?: "default" | "outline" | "pill"
}

export function StatusBadge({ status, className, variant = "default" }: StatusBadgeProps) {
  const config = ATTENDANCE_STATUS[status as AttendanceStatusKey] || {
    label: status,
    badgeClass: "bg-neutral-bg text-neutral-text border-transparent",
  }

  if (variant === "pill") {
    return (
      <span
        className={cn(
          "inline-flex rounded-full border px-2 py-[3px] text-xs leading-4 font-semibold tracking-[0.2px] whitespace-nowrap",
          config.badgeClass,
          className
        )}
      >
        {config.label}
      </span>
    )
  }

  return (
    <Badge
      variant="outline"
      className={cn(
        "rounded-full px-2 py-[3px] font-semibold tracking-[0.2px]",
        config.badgeClass,
        className
      )}
    >
      {config.label}
    </Badge>
  )
}
