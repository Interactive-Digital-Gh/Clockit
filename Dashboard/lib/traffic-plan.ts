import type { TrafficEmployee } from "./types"

export type PlanKind = "home" | "office" | "away" | "off" | "unset"

/** Where someone is planned to work on a Traffic day: a dated assignment wins, otherwise the recurring schedule's label. */
export function planKind(row: TrafficEmployee): PlanKind {
  const dated = row.work_day.planned_location
  if (dated) return dated === "home" || dated === "office" || dated === "off" ? dated : "away"
  const label = row.planned
  if (label.startsWith("Working from home") || label.startsWith("Remote")) return "home"
  if (label.startsWith("Office")) return "office"
  if (label.startsWith("Off duty") || label.startsWith("Public holiday: ")) return "off"
  if (label.startsWith("Off-site") || label.startsWith("Client program")) return "away"
  return "unset"
}

export const isLate = (row: TrafficEmployee) => !!row.clock_in && row.status === "late"
