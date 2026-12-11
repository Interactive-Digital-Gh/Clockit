"use client"

import { useCallback, useEffect, useState } from "react"
import { Activity, AlertTriangle, CheckCircle2, RefreshCw, Sparkles, Users, Workflow } from "lucide-react"
import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts"
import { RequireRole } from "@/components/require-role"
import { PageHeader } from "@/components/ui/page-header"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { api } from "@/lib/api"
import { InsightHelp } from "@/components/insight-help"
import { TooltipProvider } from "@/components/ui/tooltip"
import { INSIGHT_COLUMNS, METRIC_HELP, SECTION_HELP, type InsightColumn } from "@/lib/instrumentation-help"
import type { InstrumentationReport, InstrumentationSessionEvent } from "@/lib/instrumentation-types"

const label = (value: string) => value.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase())
const duration = (value: number | null) => value == null ? "—" : value < 1000 ? `${Math.round(value)} ms` : `${(value / 1000).toFixed(1)} s`
const count = (value: number) => value.toLocaleString()
function Table({ columns, name, rows, empty = "No events in this period." }: { columns: InsightColumn[]; name: string; rows: React.ReactNode[][]; empty?: string }) {
  return <div className="overflow-x-auto"><table aria-label={name} className="w-full text-left text-sm"><thead><tr className="border-b">{columns.map((column) => <th scope="col" className="whitespace-nowrap px-3 py-3 font-medium" key={column.label}><span className="inline-flex items-center gap-1">{column.label}<InsightHelp label={`${column.label} in ${name}`}>{column.help}</InsightHelp></span></th>)}</tr></thead><tbody>{rows.length ? rows.map((row, i) => <tr key={i} className="border-b last:border-0">{row.map((value, j) => <td key={j} className="px-3 py-3 align-top">{value}</td>)}</tr>) : <tr><td className="p-5 text-muted-foreground" colSpan={columns.length}>{empty}</td></tr>}</tbody></table></div>
}
function Section({ title, description, children }: { title: string; description: string; children: React.ReactNode }) {
  return <Card><CardHeader><CardTitle className="flex items-center justify-between gap-2"><h2>{title}</h2><InsightHelp label={title}>{description}</InsightHelp></CardTitle><p className="text-sm font-normal leading-relaxed text-muted-foreground">{description}</p></CardHeader><CardContent>{children}</CardContent></Card>
}
function InsightsGuide() {
  return <div className="grid gap-4 lg:grid-cols-2">
    <Card><CardHeader><CardTitle><h2>How to read this page</h2></CardTitle></CardHeader><CardContent className="space-y-3 text-sm leading-relaxed">
      <ol className="list-decimal space-y-2 pl-5">
        <li><strong>Start with Sessions with errors.</strong> This shows what share of recorded visits encountered a problem.</li>
        <li><strong>Check Where flows may get stuck.</strong> Look for failed or unfinished tasks that may need investigation.</li>
        <li><strong>Use Error hotspots.</strong> See which screens, devices and browsers are involved, then open an example visit.</li>
      </ol>
      <p className="text-muted-foreground">Hover, focus, or tap any question mark for an explanation. A session is a visit, not a person. <strong>1,000 ms = 1 second.</strong> A dash (—) means no measurement was received.</p>
    </CardContent></Card>
    <Card className="border-brand/20 bg-brand-subtle/30"><CardHeader><CardTitle className="flex flex-wrap items-center justify-between gap-2"><h2 className="flex items-center gap-2"><Sparkles aria-hidden="true" className="size-5 text-brand" />AI insights</h2><span className="rounded-full border bg-background px-3 py-1 text-xs font-medium">Coming soon</span></CardTitle><p className="text-sm font-normal leading-relaxed text-muted-foreground">A future assistant will explain these numbers in plain language, highlight possible problems, and suggest what to investigate next.</p></CardHeader><CardContent className="space-y-3">
      <label className="block text-sm font-medium">Ask about this report<textarea aria-label="Ask about this report (coming soon)" disabled rows={2} placeholder="For example: Where are people getting stuck, and what should we check first?" className="mt-2 block w-full resize-none rounded-xl border bg-background p-3 text-sm font-normal placeholder:text-muted-foreground disabled:cursor-not-allowed" /></label>
      <Button disabled variant="outline"><Sparkles aria-hidden="true" className="mr-2 size-4" />Explain these insights</Button>
      <p className="text-xs text-muted-foreground">AI analysis isn’t available yet. This box does not generate a summary or send report data to an AI service.</p>
    </CardContent></Card>
  </div>
}

export default function InstrumentationPage() {
  return <RequireRole allowed={["it", "super_admin"]}><TooltipProvider><SystemInsights /></TooltipProvider></RequireRole>
}
function SystemInsights() {
  const [days, setDays] = useState(7)
  const [report, setReport] = useState<InstrumentationReport | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState("")
  const [reference, setReference] = useState<string | null>(null)
  const [trail, setTrail] = useState<InstrumentationSessionEvent[] | null>(null)
  const [trailError, setTrailError] = useState("")
  const [revision, setRevision] = useState(0)
  useEffect(() => {
    let cancelled = false
    const load = async () => {
      setLoading(true)
      setError("")
      try { const data = await api.instrumentationReport(days); if (!cancelled) setReport(data) }
      catch { if (!cancelled) setError("System insights couldn’t load. Check the API connection and telemetry migration, then retry.") }
      finally { if (!cancelled) setLoading(false) }
    }
    void load()
    return () => { cancelled = true }
  }, [days, revision])
  useEffect(() => {
    if (!reference) return
    let cancelled = false
    api.instrumentationSession(reference).then((events) => { if (!cancelled) setTrail(events) }).catch(() => { if (!cancelled) setTrailError("Couldn’t load this session. Try again.") })
    return () => { cancelled = true }
  }, [reference])
  const refresh = useCallback(() => setRevision((value) => value + 1), [])
  const o = report?.overview
  const affected = o?.sessions ? (o.affected_sessions / o.sessions * 100).toFixed(1) : "0.0"
  const stalled = report?.flows.reduce((n, row) => n + Number(row.incomplete), 0) ?? 0
  const apiErrors = o?.server_errors ?? report?.api_routes.reduce((n, row) => n + Number(row.server_errors), 0) ?? 0
  const cards = [
    { title: "Observed sessions", value: count(o?.sessions ?? 0), icon: Users, detail: "Anonymous visits, not distinct people" },
    { title: "Sessions with errors", value: `${affected}%`, icon: AlertTriangle, detail: `${count(o?.affected_sessions ?? 0)} affected sessions` },
    { title: "Possibly incomplete actions", value: count(stalled), icon: Workflow, detail: "Started over 2 minutes ago; no outcome" },
    { title: "Server errors", value: count(apiErrors), icon: Activity, detail: "HTTP 5xx across all observed API routes" },
  ]
  return <div className="space-y-6">
    <PageHeader title="System insights" description="Usage, errors, and friction across Clockit. Visible only to IT and super administrators.">
      <label className="text-sm">Period <select className="ml-2 rounded-lg border bg-background p-2" value={days} onChange={(e) => setDays(Number(e.target.value))}><option value={7}>Last 7 days</option><option value={30}>Last 30 days</option><option value={90}>Last 90 days</option></select></label>
      <Button variant="outline" disabled={loading} onClick={refresh}><RefreshCw className="mr-2 size-4" />{loading ? "Loading…" : "Refresh"}</Button>
    </PageHeader>
    <InsightsGuide />
    {error && <p role="alert" className="rounded-lg border border-red-200 bg-red-50 p-4 text-red-800">{error} <button className="underline" onClick={refresh}>Retry</button></p>}
    <details className="rounded-xl border bg-muted/30 p-4 text-sm text-muted-foreground"><summary className="cursor-pointer font-medium text-foreground">About this data and your privacy</summary><p className="mt-3 leading-relaxed">These are anonymous activity reports from Clockit, not a list of employees or a screen recording. No form contents, passwords, email addresses, QR values, or full URLs are collected. Events are kept for 90 days. Some reports may be blocked or lost, so the numbers may be incomplete. An unfinished action may mean someone left the app, rather than encountered a bug. API (server-call) measurements include mobile requests; mobile screen activity appears after the updated app is installed.</p></details>
    {!loading && report && !o?.first_event && <p className="rounded-xl border p-5">No telemetry yet. Data begins after this instrumentation is deployed and people reload the website or install the updated mobile app. Old server logs are not imported.</p>}
    {report && !report.capture_enabled && <p role="status" className="rounded-xl border p-4">Event capture is disabled in this environment.</p>}
    {report && <>
      <p className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground"><CheckCircle2 className="size-4" />Showing {report.days} days. API and database responded at {new Date(report.generated_at).toLocaleString()}. {o?.first_event && `First event in this period: ${new Date(o.first_event).toLocaleString()}.`}{loading && " Updating…"}</p>
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">{cards.map((card) => <Card key={card.title}><CardContent className="space-y-2 pt-6"><div className="flex justify-between text-sm text-muted-foreground"><span className="inline-flex items-center gap-1">{card.title}<InsightHelp label={card.title}>{METRIC_HELP[card.title]}</InsightHelp></span><card.icon className="size-4" /></div><p className="text-3xl font-semibold">{card.value}</p><p className="text-xs text-muted-foreground">{card.detail}</p></CardContent></Card>)}</div>
      <Section title="Daily usage and reliability (UTC)" description={SECTION_HELP.daily}><div className="h-64 min-w-0"><ResponsiveContainer width="100%" height="100%"><LineChart data={report.trend}><CartesianGrid strokeDasharray="3 3" /><XAxis dataKey="day" tick={{ fontSize: 11 }} /><YAxis allowDecimals={false} /><Tooltip /><Line name="Page views" dataKey="views" stroke="#214b92" /><Line name="Client error events" dataKey="errors" stroke="#dc2626" /><Line name="Server failures (API 5xx)" dataKey="server_errors" stroke="#d97706" /></LineChart></ResponsiveContainer></div></Section>
      <Section title="Features people use" description={SECTION_HELP.features}><Table columns={INSIGHT_COLUMNS.features} name="features" rows={report.features.map((r) => [label(r.feature), r.sessions, r.uses, r.attempts, r.completed, r.failed, duration(r.p95_ms)])} /><p className="mt-3 text-xs text-muted-foreground">Reads are deduplicated within 30 seconds per feature/page. Attempts are intentional actions such as sign-in, clock-in, export, or saving a schedule. Polling is excluded.</p></Section>
      <Section title="Where flows may get stuck" description={SECTION_HELP.flows}><Table columns={INSIGHT_COLUMNS.flows} name="flows" rows={report.flows.map((r) => [label(r.feature), r.attempts, r.completed, r.failed, r.cancelled, r.incomplete, r.slow])} /><p className="mt-3 text-xs text-muted-foreground">Failures and missing outcomes are separate. A slow action may eventually complete; it is counted once per flow.</p></Section>
      <Section title="Pages and engagement" description={SECTION_HELP.pages}><Table columns={INSIGHT_COLUMNS.pages} name="pages" rows={report.pages.map((r) => [r.page,r.views,r.sessions,r.errors,r.affected_sessions,duration(r.average_active_ms)])} /><p className="mt-3 text-xs text-muted-foreground">Active time excludes hidden tabs; it may be missing if the browser closes before sending the final event.</p></Section>
      <Section title="Error hotspots" description={SECTION_HELP.errors}><Table columns={INSIGHT_COLUMNS.errors} name="errors" rows={report.errors.map((r) => [<span key="page">{r.page}<br /><small>{label(r.feature)} · {r.build}</small></span>, `${label(r.event)} · ${r.code}${r.status ? ` (${r.status})` : ""}`, `${r.device} / ${r.browser}`,r.sessions,r.count,new Date(r.last_seen).toLocaleString(),r.reference ? <button key="ref" className="text-primary underline" onClick={() => { setTrail(null); setTrailError(""); setReference(r.reference) }}>{r.reference.slice(0, 8)}</button> : "—"])} /></Section>
      {reference && <Section title={`Session trail · ${reference}`} description={SECTION_HELP.trail}><Button variant="outline" size="sm" onClick={() => setReference(null)}>Close trail</Button>{trailError ? <p role="alert">{trailError}</p> : !trail ? <p className="p-4">Loading trail…</p> : <Table columns={INSIGHT_COLUMNS.trail} name="trail" rows={trail.map((r) => [new Date(r.created_at).toLocaleTimeString(),r.page,label(r.event),label(r.feature),`${r.code}${r.status ? ` (${r.status})` : ""}`,duration(r.elapsed_ms)])} />}<p className="mt-3 text-xs text-muted-foreground">Up to 200 events; no account identity is stored. The reference is for one anonymous browsing session.</p></Section>}
      <Section title="API reliability and speed" description={SECTION_HELP.api}><Table columns={INSIGHT_COLUMNS.api} name="api" rows={report.api_routes.map((r) => [r.route,r.requests,r.client_errors,r.server_errors,duration(r.p95_ms)])} /><p className="mt-3 text-xs text-muted-foreground">4xx includes validation and permission failures. 5xx indicates server failures. p95 means 95% of requests were this fast or faster. Health checks, QR polling and this report are excluded.</p></Section>
      <Section title="Browser and device impact" description={SECTION_HELP.devices}><Table columns={INSIGHT_COLUMNS.devices} name="devices" rows={report.devices.map((r) => [r.device,r.browser,r.sessions,r.affected_sessions])} /></Section>
    </>}
  </div>
}
