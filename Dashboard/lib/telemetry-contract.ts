/** Explicit labels only: never report input text, query strings, or account IDs. */
export const telemetryPages = ["/login", "/scan", "/my-attendance", "/traffic", "/dashboard", "/dashboard/today", "/dashboard/me", "/dashboard/employees", "/dashboard/agencies", "/dashboard/attendance", "/dashboard/reports", "/dashboard/users", "/dashboard/qr-code", "/dashboard/notifications", "/dashboard/instrumentation", "/dashboard/work-planning", "/dashboard/work-planning/schedules", "/dashboard/traffic", "/dashboard/traffic/schedules", "/kiosk/qr-code"]
export const diagnosticEvents = ["page_view", "page_exit", "feature_used", "action_started", "action_success", "action_failed", "action_stalled", "action_cancelled", "page_loaded", "navigation", "javascript_error", "unhandled_rejection", "resource_error", "render_error", "google_started", "google_success", "google_failed", "scan_ready", "api_failed"] as const
export type DiagnosticEvent = typeof diagnosticEvents[number]
export type TelemetryFeature = "general" | "sign_in_google" | "sign_in_password" | "clock_in" | "qr_clock_in" | "clock_out" | "attendance" | "reports" | "export_csv" | "export_excel" | "export_pdf" | "email_report" | "employees" | "agencies" | "users" | "qr_management" | "notifications" | "work_planning" | "traffic" | "issue_report" | "late_reason" | "session_refresh" | "sign_out" | "navigation"
export function diagnosticPage(path: string) { return telemetryPages.includes(path) ? path : "other" }
const segments = new Set("attendance auth profiles employees agencies reports notifications issues schedules traffic me my today history clock-in clock-out google admin employee login password refresh logout qr display current rotate settings overview attendance-summary email weekly day week pattern delegations report options late-reason role push-token".split(" "))
export function telemetryRoute(path: string) {
  const parts = path.split(/[?#]/)[0].split("/").filter(Boolean)
  if (!["attendance", "auth", "profiles", "employees", "agencies", "reports", "notifications", "issues", "schedules", "traffic"].includes(parts[0])) return "other"
  return "/" + parts.slice(0, 8).map((part) => segments.has(part) ? part : "{id}").join("/")
}
export function apiFeature(path: string): TelemetryFeature | undefined {
  if (path.startsWith("/telemetry") || path === "/profiles/me" || path.startsWith("/attendance/qr/display") || path.startsWith("/attendance/qr/current")) return
  if (path.includes("late-reason")) return "late_reason"
  if (path.includes("clock-in")) return "clock_in"
  if (path.includes("clock-out")) return "clock_out"
  if (path.startsWith("/reports/email")) return "email_report"
  if (path.startsWith("/attendance/qr")) return "qr_management"
  if (path.startsWith("/attendance")) return "attendance"
  if (path.startsWith("/schedules")) return "work_planning"
  const root = path.split("/")[1]
  return ({ employees: "employees", agencies: "agencies", profiles: "users", reports: "reports", notifications: "notifications", traffic: "traffic", issues: "issue_report" } as Record<string, TelemetryFeature>)[root]
}
