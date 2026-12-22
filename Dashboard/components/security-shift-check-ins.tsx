"use client"

import { Button } from "@/components/ui/button"
import type { AttendanceRecord } from "@/lib/types"

const ghanaTime = new Intl.DateTimeFormat("en-GB", { timeZone: "Africa/Accra", hour: "2-digit", minute: "2-digit" })
const interval = 2 * 60 * 60 * 1000

export function SecurityShiftCheckIns({ record, now, onCheckIn, working }: {
  record: AttendanceRecord
  now: Date | null
  onCheckIn?: () => void
  working?: boolean
}) {
  if (!record.shift_check_ins || !record.scheduled_start_at) return null
  const start = Date.parse(record.scheduled_start_at)
  const ended = record.clock_out_time ? Date.parse(record.clock_out_time) : null
  const elapsed = ended ?? now?.getTime() ?? start
  const slots = Array.from({ length: 5 }, (_, index) => {
    const due = start + (index + 1) * interval
    const entry = record.shift_check_ins?.find(checkIn => Date.parse(checkIn.scheduled_at) === due)
    const available = ended === null && elapsed >= due && elapsed < due + interval
    const label = entry ? `Recorded at ${ghanaTime.format(new Date(entry.clock_in_time))}`
      : available ? "Due now" : elapsed >= due ? "Missed" : ended ? "Shift closed" : "Upcoming"
    return { due, entry, available, label }
  })

  return (
    <section aria-label="Security shift check-ins" className="rounded-xl border border-line bg-canvas p-3 text-left text-sm">
      <p className="font-semibold text-ink">Two-hour check-ins</p>
      <ul className="mt-2 divide-y divide-line">
        {slots.map(({ due, entry, available, label }) => (
          <li key={due} className="flex flex-wrap justify-between gap-x-2 py-1.5">
            <span className="font-medium">{ghanaTime.format(due)}</span>
            <span className={available ? "font-semibold text-brand" : "text-ink-secondary"}>
              {label}{entry && !onCheckIn && ` · ${entry.verification_source === "office_subnet" ? "Possible office" : entry.location_verified ? "Office verified" : "Location unverified"}`}
            </span>
          </li>
        ))}
      </ul>
      {onCheckIn && slots.some(slot => slot.available && !slot.entry) && (
        <Button className="mt-3 w-full" onClick={onCheckIn} disabled={working}>
          {working ? "Checking in…" : "Record check-in"}
        </Button>
      )}
    </section>
  )
}
