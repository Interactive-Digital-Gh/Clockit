"use client"

import * as React from "react"
import { Button } from "@/components/ui/button"
import { LucideIcon } from "lucide-react"
import { cn } from "@/lib/utils"

interface PageHeaderProps {
  title: string
  description?: string
  className?: string
  children?: React.ReactNode
}

export function PageHeader({ title, description, className, children }: PageHeaderProps) {
  return (
    <div className={cn("flex flex-wrap items-start justify-between gap-x-6 gap-y-4", className)}>
      <div className="min-w-0">
        <h1 className="text-[28px] leading-9 font-bold tracking-[-0.4px] text-ink">{title}</h1>
        {description && <p className="mt-1.5 text-sm leading-5 text-ink-secondary">{description}</p>}
      </div>
      {children && <div className="flex flex-wrap items-center gap-3 pt-0.5">{children}</div>}
    </div>
  )
}

interface PageHeaderAction {
  label: string
  icon?: LucideIcon
  onClick?: () => void
  href?: string
  variant?: "default" | "outline" | "secondary" | "ghost"
}

interface PageHeaderWithActionsProps extends Omit<PageHeaderProps, "children"> {
  actions?: PageHeaderAction[]
}

export function PageHeaderWithActions({
  title,
  description,
  actions = [],
  className,
}: PageHeaderWithActionsProps) {
  return (
    <PageHeader title={title} description={description} className={className}>
      {actions.map((action, index) => (
        <Button key={index} variant={action.variant} onClick={action.onClick} className="gap-2">
          {action.icon && <action.icon className="h-4 w-4" />}
          {action.label}
        </Button>
      ))}
    </PageHeader>
  )
}
