"use client"

import { useId, useState } from "react"
import { CircleHelp } from "lucide-react"
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip"

/** Hover or focus for help; tap also opens it on touch devices. */
export function InsightHelp({ label, children }: { label: string; children: string }) {
  const [open, setOpen] = useState(false)
  const descriptionId = useId()
  return <Tooltip open={open} onOpenChange={(next, details) => {
    // Base UI normally dismisses a tooltip on a trigger press. Keep a tap-open
    // help bubble visible until blur, outside press, pointer exit, or Escape.
    if (details.reason !== "trigger-press") setOpen(next)
  }}>
    <TooltipTrigger render={<button type="button" aria-label={`Explain ${label}`} aria-describedby={open ? descriptionId : undefined} onClick={() => setOpen(true)} className="inline-flex size-7 shrink-0 items-center justify-center rounded-full text-muted-foreground outline-none hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring" />}>
      <CircleHelp aria-hidden="true" className="size-4" />
    </TooltipTrigger>
    <TooltipContent id={descriptionId} role="tooltip" side="top" className="max-w-[min(20rem,calc(100vw-2rem))] whitespace-normal text-left text-[13px] leading-relaxed">
      {children}
    </TooltipContent>
  </Tooltip>
}
