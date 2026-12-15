"use client"

import { format, parseISO } from "date-fns"
import { CalendarDays } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog"
import type { PublicHolidays } from "@/lib/types"

export function PublicHolidaysDialog({ holidays }: { holidays: PublicHolidays }) {
  const entries = Object.entries(holidays).sort(([left], [right]) => left.localeCompare(right))
  return (
    <Dialog>
      <DialogTrigger render={<Button variant="outline" size="lg" />}>
        <CalendarDays aria-hidden="true" />
        Public holidays
      </DialogTrigger>
      <DialogContent className="max-h-[85svh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Ghana public holidays</DialogTitle>
          <DialogDescription>These dates apply to all agencies. Staff with dated work assignments still follow those assignments.</DialogDescription>
        </DialogHeader>
        {entries.length ? (
          <ul className="divide-y divide-line">
            {entries.map(([day, name]) => (
              <li key={day} className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 py-3 text-sm">
                <span className="font-medium text-foreground">{name}</span>
                <time dateTime={day} className="text-muted-foreground">{format(parseISO(day), "EEE, d MMM yyyy")}</time>
              </li>
            ))}
          </ul>
        ) : <p className="text-sm text-muted-foreground">No confirmed holidays have been added.</p>}
      </DialogContent>
    </Dialog>
  )
}
