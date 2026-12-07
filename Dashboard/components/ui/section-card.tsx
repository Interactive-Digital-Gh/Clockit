import * as React from "react"
import type { LucideIcon } from "lucide-react"

import { cn, getInitials } from "@/lib/utils"

/** The white rounded surface every dashboard section sits on. */
export function SectionCard({ className, ...props }: React.ComponentProps<"section">) {
  return (
    <section
      className={cn("overflow-hidden rounded-[28px] border border-line bg-card shadow-card", className)}
      {...props}
    />
  )
}

/** Icon tile + title on the left, optional actions on the right. */
export function SectionHeader({
  icon: Icon,
  title,
  children,
  className,
}: {
  icon?: LucideIcon
  title: string
  children?: React.ReactNode
  className?: string
}) {
  return (
    <div className={cn("flex flex-wrap items-center justify-between gap-3", className)}>
      <div className="flex min-w-0 items-center gap-3">
        {Icon && (
          <div className="flex size-11 shrink-0 items-center justify-center rounded-[14px] border border-line bg-canvas">
            <Icon className="size-[22px] text-[var(--hr-icon-primary)]" aria-hidden="true" />
          </div>
        )}
        <h2 className="truncate text-xl leading-7 font-semibold tracking-[-0.2px] text-ink">{title}</h2>
      </div>
      {children && <div className="flex flex-wrap items-center gap-2">{children}</div>}
    </div>
  )
}

/** Pill used for filter rows and small period labels. */
export function FilterChip({
  active = false,
  className,
  ...props
}: React.ComponentProps<"button"> & { active?: boolean }) {
  return (
    <button
      type="button"
      aria-pressed={active}
      className={cn(
        "rounded-full border px-3.5 py-[7px] text-xs leading-4 font-semibold tracking-[0.2px] whitespace-nowrap transition-colors outline-none focus-visible:ring-3 focus-visible:ring-ring/40",
        active
          ? "border-inverse bg-inverse text-white"
          : "border-line bg-card text-ink-secondary hover:border-line-strong hover:text-ink",
        className
      )}
      {...props}
    />
  )
}

export function InitialsAvatar({
  name,
  className,
  tone = "brand",
}: {
  name: string | null | undefined
  className?: string
  tone?: "brand" | "inverse"
}) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        "flex size-11 shrink-0 items-center justify-center rounded-full text-[13px] leading-[18px] font-semibold tracking-[0.1px]",
        tone === "brand" ? "bg-brand-subtle text-brand" : "bg-inverse text-white",
        className
      )}
    >
      {getInitials(name)}
    </span>
  )
}

/** Avatar + name + one line of supporting detail — the first cell of every people table. */
export function PersonCell({
  name,
  detail,
  avatarClassName,
}: {
  name: string
  detail?: string | null
  avatarClassName?: string
}) {
  return (
    <div className="flex min-w-0 items-center gap-3">
      <InitialsAvatar name={name} className={avatarClassName} />
      <div className="min-w-0">
        <p className="truncate text-base leading-6 font-medium text-ink">{name}</p>
        {detail && <p className="truncate text-[13px] leading-[18px] tracking-[0.1px] text-ink-tertiary">{detail}</p>}
      </div>
    </div>
  )
}

export type Tone = "success" | "warning" | "neutral" | "info" | "danger"

export const TONE_CLASS: Record<Tone, string> = {
  success: "bg-success-bg text-success-text",
  warning: "bg-warning-bg text-warning-text",
  neutral: "bg-neutral-bg text-neutral-text",
  info: "bg-info-bg text-info-text",
  danger: "bg-danger-bg text-alert",
}

export function TonePill({ tone, className, ...props }: React.ComponentProps<"span"> & { tone: Tone }) {
  return (
    <span
      className={cn(
        "inline-flex items-center rounded-full px-2 py-[3px] text-xs leading-4 font-semibold tracking-[0.2px] whitespace-nowrap",
        TONE_CLASS[tone],
        className
      )}
      {...props}
    />
  )
}

function pageList(current: number, total: number): (number | "gap")[] {
  if (total <= 5) return Array.from({ length: total }, (_, i) => i + 1)
  const pages = new Set([1, total, current - 1, current, current + 1].filter((p) => p >= 1 && p <= total))
  if (current <= 2) pages.add(2).add(3)
  if (current >= total - 1) pages.add(total - 1).add(total - 2)
  const sorted = [...pages].sort((a, b) => a - b)
  const out: (number | "gap")[] = []
  sorted.forEach((p, i) => {
    if (i > 0 && p - sorted[i - 1] > 1) out.push("gap")
    out.push(p)
  })
  return out
}

const pagerButton =
  "flex h-10 min-w-10 items-center justify-center rounded-xl border px-3.5 text-xs leading-4 font-semibold tracking-[0.2px] transition-colors outline-none focus-visible:ring-3 focus-visible:ring-ring/40 disabled:pointer-events-none disabled:opacity-50"

/** "Showing 1 to 8 of 48" with numbered page buttons. */
export function Pager({
  page,
  pageSize,
  total,
  onPageChange,
  className,
}: {
  page: number
  pageSize: number
  total: number
  onPageChange: (page: number) => void
  className?: string
}) {
  const totalPages = Math.max(1, Math.ceil(total / pageSize))
  if (total === 0) return null
  const first = (page - 1) * pageSize + 1
  const last = Math.min(page * pageSize, total)

  return (
    <div className={cn("flex flex-wrap items-center justify-between gap-3", className)}>
      <p className="text-sm leading-5 text-ink-secondary">
        Showing {first} to {last} of {total}
      </p>
      {totalPages > 1 && (
        <nav aria-label="Pagination" className="flex items-center gap-1">
          <button
            type="button"
            className={cn(pagerButton, "mr-1 border-line bg-card text-ink-secondary hover:border-line-strong")}
            onClick={() => onPageChange(page - 1)}
            disabled={page === 1}
          >
            Previous
          </button>
          {pageList(page, totalPages).map((p, i) =>
            p === "gap" ? (
              <span key={`gap-${i}`} className={cn(pagerButton, "border-line bg-card text-ink-secondary")}>
                …
              </span>
            ) : (
              <button
                key={p}
                type="button"
                aria-current={p === page ? "page" : undefined}
                className={cn(
                  pagerButton,
                  p === page
                    ? "border-inverse bg-inverse text-white"
                    : "border-line bg-card text-ink-secondary hover:border-line-strong"
                )}
                onClick={() => onPageChange(p)}
              >
                {p}
              </button>
            )
          )}
          <button
            type="button"
            className={cn(pagerButton, "border-line bg-card text-ink-secondary hover:border-line-strong")}
            onClick={() => onPageChange(page + 1)}
            disabled={page === totalPages}
          >
            Next
          </button>
        </nav>
      )}
    </div>
  )
}

/** Rounded "‹ label ›" control for stepping through weeks or months. */
export function PeriodStepper({
  label,
  onPrevious,
  onNext,
  nextDisabled,
  className,
  size = "md",
}: {
  label: React.ReactNode
  onPrevious: () => void
  onNext: () => void
  nextDisabled?: boolean
  className?: string
  size?: "md" | "lg"
}) {
  const arrow =
    "flex h-full w-10 items-center justify-center rounded-full text-ink-tertiary transition-colors outline-none hover:text-ink focus-visible:ring-3 focus-visible:ring-ring/40 disabled:pointer-events-none disabled:opacity-40"
  return (
    <div
      className={cn(
        "flex items-center rounded-full border border-line",
        size === "lg" ? "h-11 bg-card shadow-control" : "h-10 bg-canvas",
        className
      )}
    >
      <button type="button" aria-label="Previous period" className={arrow} onClick={onPrevious}>
        <svg width="7" height="12" viewBox="0 0 7 12" fill="none" aria-hidden="true">
          <path d="M6 1L1 6l5 5" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </button>
      <div
        className={cn(
          "min-w-28 flex-1 px-1 text-center whitespace-nowrap text-ink",
          size === "lg" ? "text-sm leading-5 font-medium" : "text-xs leading-4 font-semibold tracking-[0.2px]"
        )}
      >
        {label}
      </div>
      <button type="button" aria-label="Next period" className={arrow} onClick={onNext} disabled={nextDisabled}>
        <svg width="7" height="12" viewBox="0 0 7 12" fill="none" aria-hidden="true">
          <path d="M1 1l5 5-5 5" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </button>
    </div>
  )
}
