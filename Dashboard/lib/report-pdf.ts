// Draws the attendance report PDF (Figma "Reports export (PDF)"). Coordinates
// are CSS pixels on an A4 page (794 × 1123), matching the design one-to-one.
// This file only draws: the numbers arrive ready-made in a ReportPdfModel.

import { jsPDF } from "jspdf"
import { autoTable, type CellDef, type Styles } from "jspdf-autotable"

type RGB = [number, number, number]

export interface ReportPdfPeriod {
  /** "16 to 20 November" */
  label: string
  /** "16 to 20 Nov" */
  short: string
  /** Clock-ins per arrival band: early, L1, L2, L3. */
  counts: [number, number, number, number]
}

export interface ReportPdfRow {
  name: string
  agency: string
  /** Days in each arrival band: early, L1, L2, L3. */
  bands: [number, number, number, number]
  present: number
  absent: number
  /** "17th and 18th" */
  absentDates: string
}

export interface ReportPdfModel {
  /** "Weekly attendance report" */
  title: string
  /** "16 to 20 November 2026" */
  period: string
  /** "All agencies" */
  scope: string
  noun: "day" | "week" | "period"
  workingDays: number
  shiftStart: string | null
  current: ReportPdfPeriod
  previous: ReportPdfPeriod | null
  rows: ReportPdfRow[]
}

export interface ReportPdfAssets {
  /** Base64 TTFs. Without them the report falls back to Helvetica. */
  bodyFont?: string
  headingFont?: string
  /** PNG data URLs. */
  logo?: string
  wash?: string
}

const INK: RGB = [20, 20, 22]
const SECONDARY: RGB = [85, 85, 93]
const TERTIARY: RGB = [110, 110, 119]
const LINE: RGB = [234, 227, 222]
const CANVAS: RGB = [250, 247, 245]
const BRAND: RGB = [33, 75, 146]
const BRAND_200: RGB = [178, 195, 226]
const BRAND_SUBTLE: RGB = [238, 242, 249]
const WARNING: RGB = [146, 85, 8]

const BANDS: { label: string; range: string; color: RGB }[] = [
  { label: "Early", range: "by 08:30", color: BRAND },
  { label: "L1", range: "08:31 to 09:00", color: [129, 153, 201] },
  { label: "L2", range: "09:01 to 10:00", color: [245, 166, 35] },
  { label: "L3", range: "after 10:00", color: [209, 47, 54] },
]

const PAGE_W = 794
const PAGE_H = 1123
const LEFT = 56
const WIDTH = 682
const TOP = 120
const BOTTOM = 1040

interface TextOptions {
  size: number
  /** Line height; text is centred in it like a CSS line box. */
  lh?: number
  color?: RGB
  heading?: boolean
  bold?: boolean
  /** Lighter or heavier emphasis than `bold` (600): 500 or 700. */
  weight?: 500 | 700
  align?: "left" | "center" | "right"
  maxWidth?: number
}

const percentages = (counts: number[]): number[] => {
  const total = counts.reduce((sum, n) => sum + n, 0)
  return counts.map((n) => (total ? Math.round((n / total) * 100) : 0))
}
const members = (n: number) => `${n} team member${n === 1 ? "" : "s"}`
const share = (n: number, of: number) => (of ? Math.round((n / of) * 100) : 0)
function sentenceList(items: string[]): string {
  return items.length < 2 ? items.join("") : `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`
}

export function renderReportPdf(model: ReportPdfModel, assets: ReportPdfAssets = {}): jsPDF {
  const doc = new jsPDF({ unit: "px", format: "a4", hotfixes: ["px_scaling"] })
  const body = assets.bodyFont ? "Onest" : "helvetica"
  const heading = assets.headingFont ? "Schibsted" : "helvetica"
  if (assets.bodyFont) {
    doc.addFileToVFS("Onest.ttf", assets.bodyFont)
    doc.addFont("Onest.ttf", "Onest", "normal")
    // autoTable asks for a bold face for table heads; the file has one weight.
    doc.addFont("Onest.ttf", "Onest", "bold")
  }
  if (assets.headingFont) {
    doc.addFileToVFS("Schibsted.ttf", assets.headingFont)
    doc.addFont("Schibsted.ttf", "Schibsted", "normal")
  }

  /** Draws text in a line box whose top is `top`; returns the height used. */
  function text(value: string, x: number, top: number, o: TextOptions): number {
    const family = o.heading ? heading : body
    const lh = o.lh ?? o.size * 1.4
    const color = o.color ?? INK
    // The bundled fonts are single-weight, so bold is a hairline stroke around the fill.
    const emphasis = o.bold || !!o.weight
    const faux = emphasis && family !== "helvetica"
    doc.setFont(family, emphasis && !faux ? "bold" : "normal")
    doc.setFontSize(o.size * 0.75)
    doc.setTextColor(...color)
    if (faux) {
      doc.setDrawColor(...color)
      doc.setLineWidth(o.size * (o.weight === 500 ? 0.012 : o.weight === 700 ? 0.042 : o.size <= 13 ? 0.016 : 0.026))
    }
    const lines: string[] = o.maxWidth ? doc.splitTextToSize(value, o.maxWidth) : [value]
    lines.forEach((line, index) => {
      doc.text(line, x, top + index * lh + (lh - o.size) / 2, {
        baseline: "top",
        align: o.align ?? "left",
        renderingMode: faux ? "fillThenStroke" : "fill",
      })
    })
    return lines.length * lh
  }
  function rule(x: number, y: number, width: number) {
    doc.setFillColor(...LINE)
    doc.rect(x, y, width, 1, "F")
  }
  function frame(x: number, y: number, w: number, h: number, radius: number, fill?: RGB) {
    doc.setDrawColor(...LINE)
    doc.setLineWidth(1)
    if (fill) doc.setFillColor(...fill)
    doc.roundedRect(x, y, w, h, radius, radius, fill ? "FD" : "S")
  }
  function dot(x: number, y: number, color: RGB, radius = 5) {
    doc.setFillColor(...color)
    doc.circle(x, y, radius, "F")
  }
  function wash() {
    if (assets.wash) doc.addImage(assets.wash, "PNG", 0, 0, PAGE_W, 190)
  }
  function newPage(): number {
    doc.addPage()
    wash()
    return TOP
  }

  const team = model.rows.length
  const pct = percentages(model.current.counts)
  const lateOf = (row: ReportPdfRow) => row.bands[1] + row.bands[2] + row.bands[3]
  const absentees = model.rows.filter((row) => row.absent > 0)
  const alwaysEarly = model.rows.filter((row) => row.present > 0 && row.absent === 0 && lateOf(row) === 0)
  const repeatLate = model.rows.filter((row) => lateOf(row) >= 2)
  const alwaysLate = model.rows.filter((row) => row.present > 0 && row.absent === 0 && row.bands[0] === 0)
  const multiDay = model.workingDays > 1

  // ---- Page 1: cover -------------------------------------------------------
  wash()
  text(model.title, LEFT, 150, { size: 32, lh: 40, heading: true, weight: 700 })
  text(model.period, LEFT, 206, { size: 20, lh: 28, heading: true, bold: true, color: SECONDARY })
  text(`${model.scope} · ${members(team)} · ${model.workingDays} working day${model.workingDays === 1 ? "" : "s"}`, LEFT, 240, {
    size: 14, lh: 20, color: TERTIARY,
  })

  const cards: [string, string, RGB][] = [
    ["Early arrivals", `${pct[0]}%`, INK],
    ["Late arrivals", `${pct[1] + pct[2] + pct[3]}%`, WARNING],
    ["Absent at least once", String(absentees.length), INK],
    [multiDay ? "Early every day" : "Arrived early", String(alwaysEarly.length), INK],
  ]
  cards.forEach(([label, value, color], index) => {
    const x = LEFT + index * 173.5
    frame(x, 292, 161.5, 112, 16, CANVAS)
    text(label, x + 16, 308, { size: 13, lh: 18, color: SECONDARY })
    text(value, x + 16, 348, { size: 36, lh: 36, color })
  })

  text("In this report", LEFT, 452, { size: 20, lh: 28, heading: true, bold: true })
  const contents: [string, string][] = [
    ["Arrival times", `Charts showing when team members clocked in, compared with the ${model.noun} before.`],
    ["Days present", "A table of days early, days late and days absent for each team member."],
    ["What the table shows", multiDay ? "Who was early every day and who was late on two or more days." : "Who arrived early and who arrived late."],
    ["Absences", "A table of days absent and the dates."],
  ]
  contents.forEach(([title, detail], index) => {
    const y = 490 + index * 76
    dot(LEFT + 16, y + 18, BRAND_SUBTLE, 16)
    text(String(index + 1), LEFT + 16, y + 10, { size: 12, lh: 16, bold: true, color: BRAND, align: "center" })
    text(title, 104, y, { size: 16, lh: 24, weight: 500 })
    text(detail, 104, y + 24, { size: 13, lh: 18, color: SECONDARY, maxWidth: 634 })
    rule(104, y + 64, 634)
  })

  text("Time bands used in this report", LEFT, 812, { size: 18, lh: 26, heading: true, bold: true })
  BANDS.forEach((band, index) => {
    const x = LEFT + index * 173.5
    frame(x, 848, 161.5, 76, 14)
    dot(x + 19, 872, band.color)
    text(band.label, x + 32, 862, { size: 14, lh: 20, weight: 500 })
    const ranges = ["On time", "Up to 30 min after start", "31–90 min after start", "Over 90 min after start"]
    text(model.shiftStart ? band.range : ranges[index], x + 14, 890, { size: 13, lh: 18, color: SECONDARY })
  })
  const shiftNote = model.shiftStart ? `Shift starts at ${model.shiftStart}.` : "Arrival bands use the planned shift start."
  text(`${shiftNote} Expected days at work this ${model.noun}: ${model.workingDays}.`, LEFT, 944, {
    size: 13, lh: 18, color: TERTIARY,
  })

  // ---- Page 2: arrival times ------------------------------------------------
  let y = newPage()
  text("1. Arrival times", LEFT, y, { size: 24, lh: 32, heading: true, bold: true })
  frame(LEFT, 168, WIDTH, 330, 18)
  doc.setFillColor(...LINE)
  doc.rect(397, 200, 1, 260, "F")

  function ring(cx: number, cy: number, from: number, to: number, color: RGB) {
    const outer = 82
    const inner = 52
    const steps = Math.max(2, Math.ceil((to - from) / 0.05))
    const points: [number, number][] = []
    for (let i = 0; i <= steps; i++) {
      const a = from + ((to - from) * i) / steps
      points.push([cx + outer * Math.cos(a), cy + outer * Math.sin(a)])
    }
    for (let i = steps; i >= 0; i--) {
      const a = from + ((to - from) * i) / steps
      points.push([cx + inner * Math.cos(a), cy + inner * Math.sin(a)])
    }
    const deltas = points.slice(1).map(([px, py], i) => [px - points[i][0], py - points[i][1]])
    doc.setFillColor(...color)
    doc.lines(deltas, points[0][0], points[0][1], [1, 1], "F", true)
  }
  function donut(cx: number, caption: string, title: string, period: ReportPdfPeriod | null) {
    const cy = 330
    text(caption, cx - 147, 188, { size: 12, lh: 16, bold: true, color: SECONDARY })
    const total = period ? period.counts.reduce((sum, n) => sum + n, 0) : 0
    if (!period || total === 0) {
      ring(cx, cy, 0, Math.PI * 2, CANVAS)
      text("No clock-ins", cx, cy - 8, { size: 12, lh: 16, color: TERTIARY, align: "center" })
    } else {
      const shares = percentages(period.counts)
      const gap = period.counts.filter((n) => n > 0).length > 1 ? 0.025 : 0
      let angle = -Math.PI / 2
      // Neighbouring slivers would print their labels on top of each other, so every other one sits further out.
      let pushed = true
      period.counts.forEach((count, index) => {
        if (!count) return
        const sweep = (count / total) * Math.PI * 2
        ring(cx, cy, angle + gap, angle + sweep - gap, BANDS[index].color)
        const mid = angle + sweep / 2
        pushed = sweep < 0.35 && !pushed
        const out = pushed ? 16 : 0
        text(`${shares[index]}%`, cx + (104 + out) * Math.cos(mid), cy + (100 + out) * Math.sin(mid) - 8, { size: 12, lh: 16, bold: true, align: "center" })
        angle += sweep
      })
      text(`${shares[0]}%`, cx, 310, { size: 28, lh: 28, align: "center" })
      text("early", cx, 340, { size: 12, lh: 16, color: TERTIARY, align: "center" })
    }
    text(title, cx, 446, { size: 12, lh: 16, bold: true, align: "center" })
  }
  const thisLabel = model.noun === "period" ? "This period" : `This ${model.noun}`
  const lastLabel = model.noun === "period" ? "Previous period" : model.noun === "day" ? "Previous working day" : "Last week"
  donut(227, `Chart 1: ${thisLabel}, ${model.current.label}`, thisLabel, model.current)
  donut(568, `Chart 2: ${lastLabel}${model.previous ? `, ${model.previous.label}` : ""}`, lastLabel, model.previous)

  let legendX = LEFT
  doc.setFont(body, "normal")
  doc.setFontSize(13 * 0.75)
  for (const band of BANDS) {
    const label = `${band.label} (${band.range})`
    dot(legendX + 5, 525, band.color)
    text(label, legendX + 16, 515, { size: 13, lh: 18, color: SECONDARY })
    legendX += 16 + doc.getTextWidth(label) + 18
  }

  const previous = model.previous && model.previous.counts.some((n) => n > 0) ? model.previous : null
  const prevPct = previous ? percentages(previous.counts) : null
  const moves = prevPct ? pct.map((value, index) => value - prevPct[index]) : null
  const moved = (d: number) => (d > 0 ? `rose by ${d} point${d === 1 ? "" : "s"}` : d < 0 ? `fell by ${-d} point${d === -1 ? "" : "s"}` : "stayed the same")
  const before = model.noun === "day" ? "previous working day" : `${model.noun} before`
  y = 556
  y += text(
    moves && previous
      ? `The charts compare the ${model.noun} under review (${model.current.label}) with the ${before} (${previous.label}). ` +
        `On-time arrivals ${moved(moves[0])}. Arrivals up to 30 minutes after shift start (L1) ${moved(moves[1])}. ` +
        `Arrivals 31 to 90 minutes after shift start (L2) ${moved(moves[2])}, and arrivals over 90 minutes after shift start (L3) ${moved(moves[3])}. ` +
        `Overall, punctuality ${moves[0] > 0 ? "improved" : moves[0] < 0 ? "slipped" : "held steady"}${moves[0] !== 0 && Math.abs(moves[0]) <= 3 ? " slightly" : ""} this ${model.noun}. ` +
        "Changes are in percentage points of all clock-ins."
      : `Chart 1 shows when team members clocked in during the ${model.noun} under review (${model.current.label}). ` +
        `There were no clock-ins in the ${before} to compare with.`,
    LEFT, y, { size: 14, lh: 20, color: SECONDARY, maxWidth: WIDTH },
  )

  y += 32
  text(`Chart 3: ${model.noun === "week" ? "Week on week" : `This ${model.noun} and the one before`}, share of clock-ins (%)`, LEFT, y, { size: 12, lh: 16, bold: true, color: SECONDARY })
  y += 28
  frame(LEFT, y, WIDTH, 290, 18)
  doc.setFillColor(...BRAND)
  doc.roundedRect(80, y + 20, 10, 10, 3, 3, "F")
  text(model.current.short, 96, y + 17, { size: 12, lh: 16, color: SECONDARY })
  if (previous) {
    doc.setFillColor(...BRAND_200)
    doc.roundedRect(196, y + 20, 10, 10, 3, 3, "F")
    text(previous.short, 212, y + 17, { size: 12, lh: 16, color: SECONDARY })
  }
  const axisMax = Math.max(20, Math.ceil(Math.max(...pct, ...(prevPct ?? [0])) / 20) * 20)
  const base = y + 236
  const scale = 170 / axisMax
  doc.setDrawColor(...LINE)
  doc.setLineWidth(1)
  doc.setLineDashPattern([4, 4], 0)
  for (let tick = 0; tick <= axisMax; tick += 20) {
    doc.line(112, base - tick * scale, 714, base - tick * scale)
    text(String(tick), 102, base - tick * scale - 8, { size: 12, lh: 16, color: TERTIARY, align: "right" })
  }
  doc.setLineDashPattern([], 0)
  function bar(x: number, value: number, color: RGB, labelColor: RGB) {
    const height = Math.max(value * scale, value ? 3 : 0)
    if (height) {
      const radius = Math.min(8, height / 2)
      doc.setFillColor(...color)
      doc.roundedRect(x, base - height, 34, height, radius, radius, "F")
      doc.rect(x, base - height / 2, 34, height / 2, "F")
    }
    text(String(value), x + 17, base - height - 20, { size: 12, lh: 16, bold: true, color: labelColor, align: "center" })
  }
  BANDS.forEach((band, index) => {
    const centre = 112 + (602 * (index + 0.5)) / 4
    if (prevPct) {
      bar(centre - 37, pct[index], BRAND, INK)
      bar(centre + 3, prevPct[index], BRAND_200, TERTIARY)
    } else {
      bar(centre - 17, pct[index], BRAND, INK)
    }
    text(band.label, centre, base + 10, { size: 12, lh: 16, bold: true, align: "center" })
  })
  if (moves) {
    const names = ["early arrivals", "L1 lateness", "L2 lateness", "L3 lateness"]
    const clauses = [
      [names.filter((_, i) => moves[i] === 0), "held steady"],
      [names.filter((_, i) => moves[i] > 0), "rose"],
      [names.filter((_, i) => moves[i] < 0), "fell"],
    ].filter(([list]) => list.length > 0).map(([list, verb]) => `${sentenceList(list as string[])} ${verb}`)
    text(`Compared with the ${before}, ${sentenceList(clauses)}.`, LEFT, y + 310, { size: 14, lh: 20, color: SECONDARY, maxWidth: WIDTH })
  }

  // ---- Page 3 onwards: tables ----------------------------------------------
  const cellFont = body
  const numeric: Partial<Styles> = { halign: "center" }
  const count = (value: number, tone?: RGB): CellDef => ({
    content: String(value),
    styles: { halign: "center", textColor: tone ?? (value === 0 ? TERTIARY : INK) },
  })
  const person = (name: string): CellDef => ({ content: name, styles: { fontSize: 14 * 0.75 } })
  function table(startY: number, head: string[], rows: (CellDef | string)[][], columnStyles: Record<number, Partial<Styles>>): number {
    autoTable(doc, {
      startY,
      head: [head],
      body: rows,
      theme: "plain",
      margin: { top: TOP, left: LEFT, right: PAGE_W - LEFT - WIDTH, bottom: PAGE_H - BOTTOM },
      styles: {
        font: cellFont,
        fontSize: 13 * 0.75,
        textColor: INK,
        cellPadding: { top: 7, bottom: 7, left: 12, right: 12 },
        lineColor: LINE,
        lineWidth: { bottom: 1 },
        valign: "middle",
      },
      headStyles: { fillColor: CANVAS, textColor: SECONDARY, fontSize: 12 * 0.75, lineWidth: 0, cellPadding: { top: 9, bottom: 9, left: 12, right: 12 } },
      alternateRowStyles: { fillColor: [252, 250, 249] },
      columnStyles,
      rowPageBreak: "avoid",
      willDrawPage: (data) => {
        if (data.pageNumber > 1) wash()
      },
    })
    return (doc as jsPDF & { lastAutoTable: { finalY: number } }).lastAutoTable.finalY
  }
  /** Starts a new page when fewer than `height` pixels are left. */
  function room(height: number) {
    if (y + height > BOTTOM) y = newPage()
  }

  y = newPage()
  text("2. Days present", LEFT, y, { size: 24, lh: 32, heading: true, bold: true })
  text("Table 1: Days early, late and absent for each team member", LEFT, y + 40, { size: 12, lh: 16, bold: true, color: SECONDARY })
  y = table(
    y + 70,
    ["Team member", "Agency", "Early", "L1", "L2", "L3", "Late", "Present", "Absent"],
    model.rows.map((row) => {
      const late = lateOf(row)
      return [
        person(row.name), row.agency, count(row.bands[0]), count(row.bands[1]), count(row.bands[2]), count(row.bands[3]),
        count(late, late >= 3 ? WARNING : undefined), count(row.present), count(row.absent),
      ]
    }),
    { 0: { cellWidth: 190 }, 2: numeric, 3: numeric, 4: numeric, 5: numeric, 6: numeric, 7: numeric, 8: numeric },
  )

  y += 48
  room(200)
  text("3. What the table shows", LEFT, y, { size: 24, lh: 32, heading: true, bold: true })
  y += 46
  const expected = `The expected number of days at work this ${model.noun} was ${model.workingDays}. `
  if (alwaysEarly.length === 0) {
    y += text(`${expected}No one arrived early${multiDay ? " every day" : ""}.`, LEFT, y, { size: 14, lh: 20, color: SECONDARY, maxWidth: WIDTH })
  } else {
    y += text(
      `${expected}${members(alwaysEarly.length)}, about ${share(alwaysEarly.length, team)}% of ${team}, arrived early${multiDay ? " every day" : ""}:`,
      LEFT, y, { size: 14, lh: 20, color: SECONDARY, maxWidth: WIDTH },
    )
    y += 12
    for (const row of alwaysEarly) {
      room(28)
      dot(67, y + 10, BRAND, 3)
      text(row.agency ? `${row.name} · ${row.agency}` : row.name, 80, y, { size: 14, lh: 20 })
      y += 28
    }
  }

  if (multiDay) {
    y += 10
    room(140)
    if (repeatLate.length === 0) {
      y += text("No one was late on 2 or more days.", LEFT, y, { size: 14, lh: 20, color: SECONDARY, maxWidth: WIDTH })
    } else {
      text("Table 2: Late on 2 or more days", LEFT, y, { size: 12, lh: 16, bold: true, color: SECONDARY })
      y = table(
        y + 30,
        ["Team member", "Agency", "L1", "L2", "L3", "Late total"],
        repeatLate.map((row) => {
          const late = lateOf(row)
          return [person(row.name), row.agency, count(row.bands[1]), count(row.bands[2]), count(row.bands[3]), count(late, late >= 5 ? WARNING : undefined)]
        }),
        { 0: { cellWidth: 240 }, 2: numeric, 3: numeric, 4: numeric, 5: numeric },
      )
      y += 26
    }
    if (alwaysLate.length > 0) {
      room(60)
      y += text(
        `${members(alwaysLate.length)}, about ${share(alwaysLate.length, team)}% of the team, ${alwaysLate.length === 1 ? "was" : "were"} late every day they came in this ${model.noun}: ${sentenceList(alwaysLate.map((row) => row.name))}.`,
        LEFT, y, { size: 14, lh: 20, maxWidth: WIDTH },
      )
    }
  }

  y += 48
  room(180)
  text("4. Absences", LEFT, y, { size: 24, lh: 32, heading: true, bold: true })
  y += 40
  if (absentees.length === 0) {
    y += 6
    y += text(`No one was absent this ${model.noun}.`, LEFT, y, { size: 14, lh: 20, color: SECONDARY, maxWidth: WIDTH })
  } else {
    text(`Table 3: Team members absent this ${model.noun}`, LEFT, y, { size: 12, lh: 16, bold: true, color: SECONDARY })
    y = table(
      y + 30,
      ["Team member", "Days", "Dates with no clock-in"],
      absentees.map((row) => [person(row.name), count(row.absent), row.absentDates]),
      { 0: { cellWidth: 220 }, 1: { cellWidth: 80, halign: "center" } },
    )
    y += 26
    room(60)
    y += text(
      `${members(absentees.length)}, about ${share(absentees.length, team)}% of the team, ${absentees.length === 1 ? "was" : "were"} absent at least once. ` +
        "An absence is an expected working day with no clock-in. Clockit does not record the reason.",
      LEFT, y, { size: 14, lh: 20, color: SECONDARY, maxWidth: WIDTH },
    )
  }

  // ---- Running header and footer --------------------------------------------
  const pages = doc.getNumberOfPages()
  for (let page = 1; page <= pages; page++) {
    doc.setPage(page)
    if (assets.logo) doc.addImage(assets.logo, "PNG", LEFT, 40, 25.6, 25.6)
    text("Clockit", assets.logo ? LEFT + 33.6 : LEFT, 41.6, { size: 16, lh: 22.4, heading: true, bold: true })
    text(model.title, LEFT + WIDTH, 46, { size: 13, lh: 18, color: SECONDARY, align: "right" })
    rule(LEFT, 88, WIDTH)
    rule(LEFT, 1063, WIDTH)
    text(`${model.scope} · ${model.period}`, LEFT, 1079, { size: 12, lh: 16, color: TERTIARY })
    text(`Page ${page} of ${pages}`, LEFT + WIDTH, 1079, { size: 12, lh: 16, color: TERTIARY, align: "right" })
  }
  return doc
}
