"use client"

import { useState } from "react"
import { format, parseISO } from "date-fns"
import { CalendarIcon } from "lucide-react"

import { Button } from "@/components/ui/button"
import { Calendar } from "@/components/ui/calendar"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import type { TrafficCoverage } from "@/lib/types"

export function TrafficDateControl({ label, date, coverage, onChange }: {
  label: string
  date: Date
  coverage?: TrafficCoverage | null
  onChange: (date: Date) => void
}) {
  const [open, setOpen] = useState(false)
  const displayDate = format(date, "MMM d, yyyy")

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger render={
        <Button variant="outline" className="w-[150px] justify-start text-left font-normal" aria-label={`${label}: ${displayDate}`} />
      }>
        <CalendarIcon className="mr-2 h-4 w-4 opacity-50" />
        {displayDate}
      </PopoverTrigger>
      <PopoverContent className="w-auto p-0" align="start">
        <Calendar
          mode="single"
          selected={date}
          defaultMonth={date}
          disabled={coverage ? [{ before: parseISO(coverage.start_date) }, { after: parseISO(coverage.end_date) }] : undefined}
          onSelect={(next) => {
            if (next) {
              onChange(next)
              setOpen(false)
            }
          }}
        />
      </PopoverContent>
    </Popover>
  )
}
