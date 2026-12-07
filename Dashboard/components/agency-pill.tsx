"use client"

import { MapPin } from "lucide-react"

import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { cn } from "@/lib/utils"

/** Header pill for scoping a page to one agency. `agencies` is [id, name] pairs. */
export function AgencyPill({
  value,
  onChange,
  agencies,
  className,
}: {
  value: string
  onChange: (value: string) => void
  agencies: [string, string][]
  className?: string
}) {
  // Nothing to choose between with a single agency.
  if (agencies.length < 2) return null
  const name = value === "all" ? "All agencies" : (agencies.find(([id]) => id === value)?.[1] ?? "All agencies")
  return (
    <Select value={value} onValueChange={(next) => next && onChange(next)}>
      <SelectTrigger
        aria-label="Agency"
        className={cn(
          "h-11! min-w-[180px] gap-2 rounded-full border-line bg-card pr-4 pl-[15px] text-sm font-medium text-ink shadow-control",
          className
        )}
      >
        <MapPin className="size-5 text-[var(--hr-icon-primary)]" aria-hidden="true" />
        <span className="flex-1 truncate text-left">
          <SelectValue>{() => name}</SelectValue>
        </span>
      </SelectTrigger>
      <SelectContent>
        <SelectItem value="all">All agencies</SelectItem>
        {agencies.map(([id, label]) => (
          <SelectItem key={id} value={id}>
            {label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  )
}
