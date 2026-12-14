"use client"

import { useEffect, useState } from "react"
import { Activity, AlertTriangle, CalendarDays, ChevronDown, RefreshCw, Users, Workflow } from "lucide-react"
import type { DateRange } from "react-day-picker"
import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts"
import { RequireRole } from "@/components/require-role"
import { PageHeader } from "@/components/ui/page-header"
import { Button } from "@/components/ui/button"
import { Calendar } from "@/components/ui/calendar"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Popover, PopoverClose, PopoverContent, PopoverDescription, PopoverTitle, PopoverTrigger } from "@/components/ui/popover"
import { api, ApiError } from "@/lib/api"
import { AiInsights } from "@/components/ai-insights"
import { InsightHelp } from "@/components/insight-help"
import { TooltipProvider } from "@/components/ui/tooltip"
import { INSIGHT_COLUMNS, METRIC_HELP, SECTION_HELP, type InsightColumn } from "@/lib/instrumentation-help"
import type { InstrumentationDateRange, InstrumentationPeriod, InstrumentationReport, InstrumentationSessionEvent } from "@/lib/instrumentation-types"

const PERIOD_PRESETS = [
  { value: "today", label: "Today" },
  { value: "yesterday", label: "Yesterday" },
  { value: "7", label: "Last 7 days" },
  { value: "30", label: "Last 30 days" },
  { value: "90", label: "Last 90 days" },
] as const
type Selection = (typeof PERIOD_PRESETS)[number]["value"] | InstrumentationDateRange
type ReportResult = { selection: Selection; revision: number } & (
  { data: InstrumentationReport; period: InstrumentationPeriod } | { error: string }
)

function utcDate(now: Date, daysAgo = 0) {
  return new Date(now.getTime() - daysAgo * 86_400_000).toISOString().slice(0, 10)
}

function resolvePeriod(selection: Selection): InstrumentationPeriod {
  if (typeof selection !== "string") return selection
  if (selection === "today" || selection === "yesterday") {
    const date = utcDate(new Date(), selection === "yesterday" ? 1 : 0)
    return { date_from: date, date_to: date }
  }
  return { days: Number(selection) }
}

function formatPeriod(period: InstrumentationPeriod) {
  if ("days" in period) return `Last ${period.days} days`
  const format = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeZone: "UTC" })
  return `${format.formatRange(new Date(period.date_from), new Date(period.date_to))} (UTC)`
}

function formatRollingWindow(start: string, end: string) {
  const format = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short", timeZone: "UTC" })
  return `${format.formatRange(new Date(start), new Date(end))} (UTC)`
}

function PeriodFilter({ selection, periodLabel, retentionDays, updatedAt, loading, onChange, onRefresh }: {
  selection: Selection
  periodLabel: string
  retentionDays: number
  updatedAt?: string
  loading: boolean
  onChange: (selection: Selection) => void
  onRefresh: () => void
}) {
  const [open, setOpen] = useState(false)
  const [draft, setDraft] = useState<DateRange>()
  const custom = typeof selection === "string" ? null : selection
  const now = new Date()
  const oldest = new Date(utcDate(now, retentionDays))
  const today = new Date(utcDate(now))
  const dates = draft?.from ? { date_from: utcDate(draft.from), date_to: utcDate(draft.to ?? draft.from) } : null

  return (
    <div className="@container rounded-2xl border border-line bg-card p-3 shadow-control sm:px-4">
      <div className="flex flex-wrap items-center gap-2.5 @min-[47rem]:gap-3">
        <span className="w-full text-sm font-semibold text-foreground @min-[47rem]:w-auto">Period</span>
        <div role="group" aria-label="Period presets" className="grid w-full grid-cols-6 gap-0.5 rounded-xl bg-muted p-1 @min-[29rem]:flex @min-[47rem]:w-auto">
          {PERIOD_PRESETS.map(({ value, label }, index) => (
            <button
              key={value}
              type="button"
              aria-pressed={selection === value}
              onClick={() => { if (selection !== value) onChange(value) }}
              className={`min-h-9 flex-1 cursor-pointer rounded-lg px-2.5 text-[13px] font-semibold whitespace-nowrap text-muted-foreground transition-colors hover:bg-background/70 hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ring aria-pressed:bg-primary aria-pressed:text-primary-foreground aria-pressed:shadow-xs @min-[47rem]:flex-none @min-[47rem]:px-3 ${index < 2 ? "col-span-3" : "col-span-2"}`}
            >
              {label}
            </button>
          ))}
        </div>
        <Popover open={open} onOpenChange={(nextOpen) => {
          setOpen(nextOpen)
          if (nextOpen) setDraft(custom ? { from: new Date(custom.date_from), to: new Date(custom.date_to) } : undefined)
        }}>
          <PopoverTrigger render={<Button
            variant="outline"
            className={`h-9 rounded-xl px-3 ${custom ? "border-primary/30 bg-brand-subtle text-primary hover:bg-brand-subtle dark:bg-primary/15" : ""}`}
            aria-label={custom ? "Custom dates, selected" : "Custom dates"}
          />}>
            <CalendarDays aria-hidden="true" className="size-4" />
            Custom dates
            <ChevronDown aria-hidden="true" className="size-3.5 text-muted-foreground" />
          </PopoverTrigger>
          <PopoverContent align="start" sideOffset={8} initialFocus={false} finalFocus className="max-h-(--available-height) w-[min(21rem,calc(100vw-1.5rem))] overflow-y-auto rounded-2xl p-0">
            <div className="border-b border-line px-4 py-3">
              <PopoverTitle>Custom dates</PopoverTitle>
              <PopoverDescription className="mt-1.5 text-xs">Pick a single day or the first and last day of a range. Dates use UTC.</PopoverDescription>
            </div>
            <Calendar
              mode="range"
              timeZone="UTC"
              today={today}
              selected={draft}
              onSelect={setDraft}
              resetOnSelect
              autoFocus
              defaultMonth={draft?.to ?? today}
              startMonth={oldest}
              endMonth={today}
              disabled={[{ before: oldest }, { after: today }]}
              showOutsideDays={false}
              className="mx-auto [--cell-size:--spacing(9)]"
            />
            <div className="space-y-2 border-t border-line px-4 py-3">
              <p role="status" className="text-sm font-medium text-foreground">{dates ? formatPeriod(dates) : "Select dates to apply"}</p>
              {dates?.date_from === utcDate(oldest) && <p className="text-xs text-muted-foreground">The oldest date may have partial data.</p>}
              <div className="flex justify-end gap-2">
                <PopoverClose render={<Button variant="ghost" className="h-9 px-3" />}>Cancel</PopoverClose>
                <Button type="button" className="h-9 px-3.5" disabled={!dates} onClick={() => {
                  if (!dates) return
                  onChange(dates)
                  setOpen(false)
                }}>Apply dates</Button>
              </div>
            </div>
          </PopoverContent>
        </Popover>
        <Button variant="ghost" className="ml-auto h-9 px-2.5 text-muted-foreground" disabled={loading} onClick={onRefresh} aria-label="Refresh insights">
          <RefreshCw aria-hidden="true" className={`size-4 ${loading ? "motion-safe:animate-spin" : ""}`} />
          Refresh
        </Button>
      </div>
      <div role="status" className="mt-3 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 border-t border-line pt-2.5 text-xs text-muted-foreground">
        <p className="font-semibold text-foreground">{periodLabel}</p>
        {loading && <p>Loading insights…</p>}
        {!loading && updatedAt && <p>Updated <time dateTime={updatedAt} title={new Date(updatedAt).toLocaleString()}>{new Date(updatedAt).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" })}</time></p>}
      </div>
    </div>
  )
}

const label = (value: string) => value.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase())
const duration = (value: number | null) => value == null ? "—" : value < 1000 ? `${Math.round(value)} ms` : `${(value / 1000).toFixed(1)} s`
const count = (value: number) => value.toLocaleString()
function Table({ columns, name, rows, empty = "No events in this period." }: { columns: InsightColumn[]; name: string; rows: React.ReactNode[][]; empty?: string }) {
  return <div className="overflow-x-auto"><table aria-label={name} className="w-full text-left text-sm"><thead><tr className="border-b">{columns.map((column) => <th scope="col" className="whitespace-nowrap px-3 py-3 font-medium" key={column.label}><span className="inline-flex items-center gap-1">{column.label}<InsightHelp label={`${column.label} in ${name}`}>{column.help}</InsightHelp></span></th>)}</tr></thead><tbody>{rows.length ? rows.map((row, i) => <tr key={i} className="border-b last:border-0">{row.map((value, j) => <td key={j} className="px-3 py-3 align-top">{value}</td>)}</tr>) : <tr><td className="p-5 text-muted-foreground" colSpan={columns.length}>{empty}</td></tr>}</tbody></table></div>
}
function Section({ title, description, children }: { title: string; description: string; children: React.ReactNode }) {
  return <Card><CardHeader><CardTitle className="flex items-center justify-between gap-2"><h2>{title}</h2><InsightHelp label={title}>{description}</InsightHelp></CardTitle><p className="text-sm font-normal leading-relaxed text-muted-foreground">{description}</p></CardHeader><CardContent>{children}</CardContent></Card>
}
function InsightsGuide({ period, periodLabel, disabled }: { period: InstrumentationPeriod | null; periodLabel: string; disabled: boolean }) {
  return <div className="grid gap-4 lg:grid-cols-2">
    <Card><CardHeader><CardTitle><h2>How to read this page</h2></CardTitle></CardHeader><CardContent className="space-y-3 text-sm leading-relaxed">
      <ol className="list-decimal space-y-2 pl-5">
        <li><strong>Start with Sessions with errors.</strong> This shows what share of recorded visits encountered a problem.</li>
        <li><strong>Check Where flows may get stuck.</strong> Look for failed or unfinished tasks that may need investigation.</li>
        <li><strong>Use Error hotspots.</strong> See which screens, devices and browsers are involved, then open an example visit.</li>
      </ol>
      <p className="text-muted-foreground">Hover, focus, or tap any question mark for an explanation. A session is a visit, not a person. <strong>1,000 ms = 1 second.</strong> A dash (—) means no measurement was received.</p>
    </CardContent></Card>
    <AiInsights key={periodLabel} period={period} periodLabel={periodLabel} disabled={disabled} />
  </div>
}

export default function InstrumentationPage() {
  return <RequireRole allowed={["it", "super_admin"]}><TooltipProvider><SystemInsights /></TooltipProvider></RequireRole>
}
function SystemInsights() {
  const [selection, setSelection] = useState<Selection>("7")
  const [result, setResult] = useState<ReportResult | null>(null)
  const [reference, setReference] = useState<string | null>(null)
  const [trail, setTrail] = useState<InstrumentationSessionEvent[] | null>(null)
  const [trailError, setTrailError] = useState("")
  const [revision, setRevision] = useState(0)
  useEffect(() => {
    const controller = new AbortController()
    const period = resolvePeriod(selection)
    api.instrumentationReport(period, controller.signal)
      .then((data) => {
        if (!controller.signal.aborted) setResult({ selection, revision, data, period })
      })
      .catch((error: unknown) => {
        if (!controller.signal.aborted) {
          const message = error instanceof ApiError && error.status === 422
            ? error.message
            : "System insights couldn’t load. Check the API connection and telemetry migration, then retry."
          setResult({ selection, revision, error: message })
        }
      })
    return () => controller.abort()
  }, [selection, revision])
  useEffect(() => {
    if (!reference) return
    let cancelled = false
    api.instrumentationSession(reference).then((events) => { if (!cancelled) setTrail(events) }).catch(() => { if (!cancelled) setTrailError("Couldn’t load this session. Try again.") })
    return () => { cancelled = true }
  }, [reference])
  const current = result?.selection === selection ? result : null
  const loading = current?.revision !== revision
  const report = current && "data" in current ? current.data : null
  const period = current && "period" in current ? current.period : null
  const periodLabel = period ? formatPeriod(period) : ""
  const filterLabel = period && "days" in period && report?.period_start && report.period_end
    ? formatRollingWindow(report.period_start, report.period_end)
    : periodLabel || formatPeriod(resolvePeriod(selection))
  const error = !loading && current && "error" in current ? current.error : ""

  function refresh() {
    setRevision((value) => value + 1)
  }

  function applySelection(next: Selection) {
    setSelection(next)
    setReference(null)
    refresh()
  }
  const o = report?.overview
  const affected = o?.sessions ? (o.affected_sessions / o.sessions * 100).toFixed(1) : "0.0"
  const stalled = report?.flows.reduce((n, row) => n + Number(row.incomplete), 0) ?? 0
  const apiErrors = o?.server_errors ?? report?.api_routes.reduce((n, row) => n + Number(row.server_errors), 0) ?? 0
  const cards = [
    { title: "Distinct signed-in users", value: o?.first_user_event ? count(o.distinct_users ?? 0) : "—", icon: Users, detail: o?.first_user_event ? `${count(o.staff_users ?? 0)} staff · ${count(o.admin_users ?? 0)} administrators` : "No identified account activity yet" },
    { title: "Observed sessions", value: count(o?.sessions ?? 0), icon: Users, detail: "Anonymous visits, not distinct people" },
    { title: "Sessions with errors", value: `${affected}%`, icon: AlertTriangle, detail: `${count(o?.affected_sessions ?? 0)} affected sessions` },
    { title: "Possibly incomplete actions", value: count(stalled), icon: Workflow, detail: "No outcome after 2 minutes in this period" },
    { title: "Server errors", value: count(apiErrors), icon: Activity, detail: "HTTP 5xx across all observed API routes" },
  ]
  return <div className="space-y-6">
    <PageHeader title="System insights" description="Usage, errors, and friction across Clockit. Visible only to IT and super administrators." />
    <PeriodFilter
      selection={selection}
      periodLabel={filterLabel}
      retentionDays={report?.retention_days ?? 90}
      updatedAt={report?.generated_at}
      loading={loading}
      onChange={applySelection}
      onRefresh={refresh}
    />
    {error && <p role="alert" className="rounded-lg border border-red-200 bg-red-50 p-4 text-red-800">{error} <button className="underline" onClick={refresh}>Retry</button></p>}
    <InsightsGuide period={period} periodLabel={periodLabel} disabled={loading || !report} />
    <details className="rounded-xl border bg-muted/30 p-4 text-sm text-muted-foreground"><summary className="cursor-pointer font-medium text-foreground">About this data and your privacy</summary><p className="mt-3 leading-relaxed">These are aggregate activity reports from Clockit, not a list of employees or a screen recording. A server-generated account code counts signed-in users across visits and devices. No names, form contents, passwords, email addresses, QR values, or full URLs are stored in telemetry. Events are kept for 90 days. Some reports may be blocked or lost, so the numbers may be incomplete. An unfinished action may mean someone left the app, rather than encountered a bug. API (server-call) measurements include mobile requests; mobile screen activity appears after the updated app is installed.</p>{o?.first_event && <p className="mt-2">First event in this period: {new Date(o.first_event).toLocaleString()}.</p>}</details>
    {!loading && report && !o?.first_event && <p className="rounded-xl border p-5">No telemetry was recorded in this period.</p>}
    {report && !report.capture_enabled && <p role="status" className="rounded-xl border p-4">Event capture is disabled in this environment.</p>}
    {report && <>
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-5">{cards.map((card) => <Card key={card.title}><CardContent className="space-y-2 pt-6"><div className="flex justify-between text-sm text-muted-foreground"><span className="inline-flex items-center gap-1">{card.title}<InsightHelp label={card.title}>{METRIC_HELP[card.title]}</InsightHelp></span><card.icon className="size-4" /></div><p className="text-3xl font-semibold">{card.value}</p><p className="text-xs text-muted-foreground">{card.detail}</p></CardContent></Card>)}</div>
      <p className="text-xs leading-relaxed text-muted-foreground">Distinct users count signed-in work accounts using the server, across web and mobile. Anonymous visitors, kiosk activity and failed sign-ins are excluded. Historical anonymous visits cannot be identified.{o?.first_user_event && ` First identified activity in this period: ${new Date(o.first_user_event).toLocaleString()}.`} Staff and administrator counts may overlap if an account changed roles.</p>
      <Section title="Daily usage and reliability (UTC)" description={SECTION_HELP.daily}><div className="h-64 min-w-0"><ResponsiveContainer width="100%" height="100%"><LineChart data={report.trend}><CartesianGrid strokeDasharray="3 3" /><XAxis dataKey="day" tick={{ fontSize: 11 }} /><YAxis allowDecimals={false} /><Tooltip /><Line name="Distinct signed-in users" dataKey="users" stroke="#16805d" /><Line name="Page views" dataKey="views" stroke="#214b92" /><Line name="Client error events" dataKey="errors" stroke="#dc2626" /><Line name="Server failures (API 5xx)" dataKey="server_errors" stroke="#d97706" /></LineChart></ResponsiveContainer></div></Section>
      <Section title="Features people use" description={SECTION_HELP.features}><Table columns={INSIGHT_COLUMNS.features} name="features" rows={report.features.map((r) => [label(r.feature), r.sessions, r.uses, r.attempts, r.completed, r.failed, duration(r.p95_ms)])} /><p className="mt-3 text-xs text-muted-foreground">Reads are deduplicated within 30 seconds per feature/page. Attempts are intentional actions such as sign-in, clock-in, export, or saving a schedule. Polling is excluded.</p></Section>
      <Section title="Where flows may get stuck" description={SECTION_HELP.flows}><Table columns={INSIGHT_COLUMNS.flows} name="flows" rows={report.flows.map((r) => [label(r.feature), r.attempts, r.completed, r.failed, r.cancelled, r.incomplete, r.slow])} /><p className="mt-3 text-xs text-muted-foreground">Failures and missing outcomes are separate. A slow action may eventually complete; it is counted once per flow.</p></Section>
      <Section title="Pages and engagement" description={SECTION_HELP.pages}><Table columns={INSIGHT_COLUMNS.pages} name="pages" rows={report.pages.map((r) => [r.page,r.views,r.sessions,r.errors,r.affected_sessions,duration(r.average_active_ms)])} /><p className="mt-3 text-xs text-muted-foreground">Active time excludes hidden tabs; it may be missing if the browser closes before sending the final event.</p></Section>
      <Section title="Error hotspots" description={SECTION_HELP.errors}><Table columns={INSIGHT_COLUMNS.errors} name="errors" rows={report.errors.map((r) => [<span key="page">{r.page}<br /><small>{label(r.feature)} · {r.build}</small></span>, `${label(r.event)} · ${r.code}${r.status ? ` (${r.status})` : ""}`, `${r.device} / ${r.browser}`,r.sessions,r.count,new Date(r.last_seen).toLocaleString(),r.reference ? <button key="ref" className="text-primary underline" onClick={() => { setTrail(null); setTrailError(""); setReference(r.reference) }}>{r.reference.slice(0, 8)}</button> : "—"])} /></Section>
      {reference && <Section title={`Session trail · ${reference}`} description={SECTION_HELP.trail}><Button variant="outline" size="sm" onClick={() => setReference(null)}>Close trail</Button>{trailError ? <p role="alert">{trailError}</p> : !trail ? <p className="p-4">Loading trail…</p> : <Table columns={INSIGHT_COLUMNS.trail} name="trail" rows={trail.map((r) => [new Date(r.created_at).toLocaleTimeString(),r.page,label(r.event),label(r.feature),`${r.code}${r.status ? ` (${r.status})` : ""}`,duration(r.elapsed_ms)])} />}<p className="mt-3 text-xs text-muted-foreground">Up to 200 events; no names or account identifiers are shown. The reference is for one anonymous browsing session.</p></Section>}
      <Section title="API reliability and speed" description={SECTION_HELP.api}><Table columns={INSIGHT_COLUMNS.api} name="api" rows={report.api_routes.map((r) => [r.route,r.requests,r.client_errors,r.server_errors,duration(r.p95_ms)])} /><p className="mt-3 text-xs text-muted-foreground">4xx includes validation and permission failures. 5xx indicates server failures. p95 means 95% of requests were this fast or faster. Health checks, QR polling and this report are excluded.</p></Section>
      <Section title="Browser and device impact" description={SECTION_HELP.devices}><Table columns={INSIGHT_COLUMNS.devices} name="devices" rows={report.devices.map((r) => [r.device,r.browser,r.sessions,r.affected_sessions])} /></Section>
    </>}
  </div>
}
