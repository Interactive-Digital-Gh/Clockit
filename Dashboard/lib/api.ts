import type { AdminNotification, Agency, AttendanceQrSettings, AttendanceQrToken, AttendanceRecord, Employee, Profile, Role, StaffWorkDay, TrafficCoverage, TrafficDelegation, TrafficEmployee, TrafficReportSummary, WorkSchedule } from "@/lib/types"

import { authenticatedRequest, checkResponse, signIn, signOut } from "@/lib/browser-session"
export { ApiError } from "@/lib/browser-session"
import { emitTelemetry, startTelemetryAction, trackFeature } from "@/lib/client-diagnostics"
import { apiFeature } from "@/lib/telemetry-contract"
import type { InstrumentationPeriod, InstrumentationReport, InstrumentationSessionEvent } from "@/lib/instrumentation-types"
import type { PersonalSchedule, RiteVizorRosterPreview, ScheduleWeek, StaffLocation, WorkPattern } from "@/lib/types"

const API_URL = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:8010"

export type IssueCategory = "general" | "technical" | "missed_scan" | "late_arrival" | "time_correction"

async function apiResponse(path: string, options: RequestInit = {}): Promise<Response> {
  const send = (token: string | null) => fetch(API_URL + path, {
    ...options,
    headers: {
      "content-type": "application/json",
      ...(token ? { authorization: "Bearer " + token } : {}),
      ...options.headers,
    },
  })
  const feature = apiFeature(path)
  const started = typeof performance !== "undefined" ? performance.now() : 0
  const mutation = (options.method ?? "GET") !== "GET"
  const action = feature && mutation ? startTelemetryAction(feature === "clock_in" && typeof window !== "undefined" && window.location.pathname === "/scan" ? "qr_clock_in" : feature, path) : undefined
  try {
    const response = path === "/attendance/qr/display" ? await send(null) : await authenticatedRequest(send)
    const result = await checkResponse(response)
    action?.(undefined, response.status)
    if (feature && !mutation && typeof window !== "undefined") trackFeature(feature, path)
    return result
  } catch (error) {
    const status = error instanceof Error && "status" in error ? Number(error.status) : undefined
    action?.(error, status)
    if (!action && feature) emitTelemetry("api_failed", { feature, route: path, error, status, duration: performance.now() - started })
    throw error
  }
}

async function apiFetch<T>(path: string, options: RequestInit = {}): Promise<T> {
  const res = await apiResponse(path, options)
  if (res.status === 204) return undefined as T
  return res.json() as Promise<T>
}

// --- Response shapes not already in lib/types --------------------------------
export interface OverviewMetrics {
  employees: number
  agencies: number
  clocked_in_today: number
  late_today: number
}

export interface AttendanceQuery {
  date_from?: string // YYYY-MM-DD
  date_to?: string
  on_date?: string
  agency_id?: string
  status?: "present" | "late"
  limit?: number
}

export interface TemporaryStaffDetails {
  name: string
  email: string
  agency_id: string
  employment_type: "Intern" | "National Service" | "Security Officer"
  access_ends_on: string
}

interface TemporaryStaffInvitation {
  employee: Employee
  invitation_sent: boolean
}

// --- API -----------------------------------------------------------------
export const api = {
  instrumentationInsights: (period: InstrumentationPeriod, question: string, signal?: AbortSignal) =>
    apiFetch<{ answer: string; generated_at: string; days: number }>("/telemetry/insights", {
      method: "POST", body: JSON.stringify({ ...period, question }), signal, cache: "no-store",
    }),
  instrumentationReport: (period: InstrumentationPeriod, signal?: AbortSignal) => {
    const query = new URLSearchParams("days" in period ? { days: String(period.days) } : period)
    return apiFetch<InstrumentationReport>(`/telemetry/report?${query}`, { signal, cache: "no-store" })
  },
  instrumentationSession: (reference: string) => apiFetch<InstrumentationSessionEvent[]>(`/telemetry/sessions/${reference}`, { cache: "no-store" }),
  // Auth
  /** Exchange a Google ID token (from Google Identity Services) for our JWT. */
  googleLogin: (idToken: string) => signIn("google", { id_token: idToken }),
  passwordLogin: (email: string, password: string) => signIn("password", { email, password }),
  changeTemporaryPassword: (current_password: string, new_password: string) =>
    apiFetch<void>("/auth/temporary/password", {
      method: "POST",
      body: JSON.stringify({ current_password, new_password }),
    }),
  setProfilePassword: (id: string, password: string) =>
    apiFetch<undefined>(`/profiles/${id}/password`, {
      method: "PATCH",
      body: JSON.stringify({ password }),
    }),
  issueOptions: () => apiFetch<{ attendance_available: boolean }>("/issues/options", { cache: "no-store" }),
  reportIssue: (details: string, source: "Dashboard", category: IssueCategory) =>
    apiFetch<void>("/issues", {
      method: "POST",
      body: JSON.stringify({ details, source, category }),
    }),
  logout: signOut,
  me: () => apiFetch<Profile>("/profiles/me", { cache: "no-store" }),
  /** The signed-in user's own attendance (any role). */
  myAttendance: (limit = 60) => apiFetch<AttendanceRecord[]>(`/attendance/my?limit=${limit}`),
  myToday: () => apiFetch<AttendanceRecord | null>("/attendance/my/today"),
  mySchedule: () => apiFetch<PersonalSchedule>("/attendance/my/schedule", { cache: "no-store" }),
  myClockIn: (body: { qr_token?: string; shift_check_in?: boolean; latitude?: number | null; longitude?: number | null; location_accuracy_m?: number | null } = {}) =>
    apiFetch<AttendanceRecord>("/attendance/my/clock-in", {
      method: "POST",
      body: JSON.stringify(body),
    }),
  myClockOut: () => apiFetch<AttendanceRecord>("/attendance/my/clock-out", { method: "POST" }),
  clockInEmployee: (employeeId: string, reason: string, clockInTime?: string) =>
    apiFetch<AttendanceRecord>("/attendance/employees/clock-in", {
      method: "POST",
      body: JSON.stringify({ employee_id: employeeId, reason, clock_in_time: clockInTime }),
    }),
  saveMyLateReason: (recordId: string, reason: string) =>
    apiFetch<void>(`/attendance/my/${recordId}/late-reason`, {
      method: "PUT",
      body: JSON.stringify({ reason }),
    }),
  saveWorkLocationNote: (recordId: string, note: string | null) =>
    apiFetch<void>(`/attendance/records/${recordId}/work-location-note`, {
      method: "PUT",
      body: JSON.stringify({ note }),
    }),
  /** The currently-valid attendance QR token, to check a scan against before clocking in. */
  qrCurrent: () => apiFetch<AttendanceQrToken>("/attendance/qr/current"),

  // Attendance QR management (admin roles)
  attendanceQr: () => apiFetch<AttendanceQrToken>("/attendance/qr"),
  rotateAttendanceQr: () => apiFetch<AttendanceQrToken>("/attendance/qr/rotate", { method: "POST" }),
  qrSettings: () => apiFetch<AttendanceQrSettings>("/attendance/qr/settings"),
  updateQrSettings: (rotation_seconds: number) =>
    apiFetch<AttendanceQrSettings>("/attendance/qr/settings", {
      method: "PATCH",
      body: JSON.stringify({ rotation_seconds }),
    }),

  /** No-auth read of the current QR token, for the public front-desk kiosk display. */
  qrDisplay: () => apiFetch<AttendanceQrToken>("/attendance/qr/display"),

  trafficDay: (day: string) =>
    apiFetch<{ day: string; employees: TrafficEmployee[] }>(`/traffic/day?${new URLSearchParams({ day })}`, { cache: "no-store" }),
  scheduleWeek: (id: string, week: string, trafficWorkspace: boolean) =>
    apiFetch<ScheduleWeek>(`/schedules/${id}/week/${week}?traffic_workspace=${trafficWorkspace}`, { cache: "no-store" }),
  saveScheduleWeek: (id: string, week: string, version: string, days: { day: string; revision: number; location: StaffLocation | null }[], trafficWorkspace: boolean) =>
    apiFetch<void>(`/schedules/${id}/week/${week}?traffic_workspace=${trafficWorkspace}`, { method: "PATCH", body: JSON.stringify({ version, days }) }),
  saveWorkPattern: (id: string, version: string, pattern: WorkPattern | null, trafficWorkspace = false) =>
    apiFetch<void>(`/schedules/${id}/pattern?traffic_workspace=${trafficWorkspace}`, { method: "PUT", body: JSON.stringify({ version, pattern }) }),
  trafficDelegations: () => apiFetch<TrafficDelegation[]>("/traffic/delegations", { cache: "no-store" }),
  delegateTraffic: (body: TrafficCoverage & { staff_email: string }) =>
    apiFetch<TrafficDelegation>("/traffic/delegations", { method: "POST", body: JSON.stringify(body) }),
  revokeTrafficDelegation: (id: string) =>
    apiFetch<void>(`/traffic/delegations/${id}`, { method: "DELETE" }),
  saveTrafficWorkDay: (day: string, employeeId: string, body: StaffWorkDay) =>
    apiFetch<StaffWorkDay>(`/traffic/day/${day}/employees/${employeeId}`, {
      method: "PUT",
      body: JSON.stringify(body),
    }),
  async trafficReport(start: string, end: string, format: "csv" | "pdf") {
    const params = new URLSearchParams({ date_from: start, date_to: end, format })
    const response = await apiResponse(`/traffic/report?${params}`, { cache: "no-store" })
    return response.blob()
  },
  trafficReportSummary: (start: string, end: string) => {
    const params = new URLSearchParams({ date_from: start, date_to: end })
    return apiFetch<TrafficReportSummary>(`/traffic/report/summary?${params}`, { cache: "no-store" })
  },

  // Data
  overview: () => apiFetch<OverviewMetrics>("/reports/overview"),
  /** Server builds the report for the range and emails it (PDF + CSV attached). */
  emailReport: (body: { date_from: string; date_to: string; to?: string; message?: string }) =>
    apiFetch<{ sent: boolean; to: string }>("/reports/email", {
      method: "POST",
      body: JSON.stringify(body),
    }),
  employees: () => apiFetch<Employee[]>("/employees", { cache: "no-store" }),
  previewRiteVizorRoster: () => apiFetch<RiteVizorRosterPreview>("/employees/ritevizor/preview", { method: "POST", cache: "no-store" }),
  applyRiteVizorRoster: (revision: string) => apiFetch<RiteVizorRosterPreview>("/employees/ritevizor/apply", {
    method: "POST", body: JSON.stringify({ revision }), cache: "no-store",
  }),
  createTemporaryStaff: (details: TemporaryStaffDetails) =>
    apiFetch<TemporaryStaffInvitation>("/employees/temporary", {
      method: "POST", body: JSON.stringify(details),
    }),
  resendTemporaryStaffInvitation: (id: string) =>
    apiFetch<TemporaryStaffInvitation>(`/employees/${id}/temporary-invitation`, { method: "POST" }),
  setEmployeePassword: (id: string, password: string) =>
    apiFetch<void>(`/employees/${id}/password`, {
      method: "PATCH",
      body: JSON.stringify({ password }),
    }),
  employee: (id: string) => apiFetch<Employee>(`/employees/${id}`, { cache: "no-store" }),
  updateEmployee: (id: string, body: { agency_id?: string | null; work_schedule?: WorkSchedule | null }) =>
    apiFetch<Employee>(`/employees/${id}`, {
      method: "PATCH",
      body: JSON.stringify(body),
    }),
  agencies: () => apiFetch<Agency[]>("/agencies"),
  async agencyLogo(id?: string) {
    const path = id ? `/agencies/${id}/logo` : "/traffic/logo"
    const response = await apiResponse(path, { cache: "no-store" })
    return response.status === 204 ? null : response.blob()
  },
  uploadAgencyLogo: (id: string, file: File) =>
    apiFetch<Agency>(`/agencies/${id}/logo`, {
      method: "PUT",
      headers: { "content-type": file.type || "application/octet-stream" },
      body: file,
    }),
  removeAgencyLogo: (id: string) =>
    apiFetch<Agency>(`/agencies/${id}/logo`, { method: "DELETE" }),
  profiles: () => apiFetch<Profile[]>("/profiles"),

  attendance(query: AttendanceQuery = {}) {
    const params = new URLSearchParams()
    if (query.date_from) params.set("date_from", query.date_from)
    if (query.date_to) params.set("date_to", query.date_to)
    if (query.on_date) params.set("on_date", query.on_date)
    if (query.agency_id) params.set("agency_id", query.agency_id)
    if (query.status) params.set("status", query.status)
    params.set("limit", String(query.limit ?? 5000))
    return apiFetch<AttendanceRecord[]>(`/attendance?${params.toString()}`, { cache: "no-store" })
  },

  createAgency: (body: { name: string; agency_code?: string; address?: string }) =>
    apiFetch<Agency>("/agencies", {
      method: "POST",
      body: JSON.stringify(body),
    }),
  updateAgency: (id: string, body: { name?: string; agency_code?: string | null; address?: string | null }) =>
    apiFetch<Agency>(`/agencies/${id}`, {
      method: "PATCH",
      body: JSON.stringify(body),
    }),
  /** One PATCH for everything the agency editor holds: details, WiFi rules and geofence. */
  saveAgency: (
    id: string,
    body: {
      name: string
      agency_code: string | null
      address: string | null
      network_config: Agency["network_config"]
      latitude: number | null
      longitude: number | null
      geofence_radius_m: number | null
    },
  ) =>
    apiFetch<Agency>(`/agencies/${id}`, {
      method: "PATCH",
      body: JSON.stringify(body),
    }),
  deleteAgency: (id: string) => apiFetch<undefined>(`/agencies/${id}`, { method: "DELETE" }),
  updateAgencyNetworkConfig: (id: string, network_config: Agency["network_config"]) =>
    apiFetch<Agency>(`/agencies/${id}`, {
      method: "PATCH",
      body: JSON.stringify({ network_config }),
    }),
  updateAgencyLocation: (
    id: string,
    body: { latitude: number | null; longitude: number | null; geofence_radius_m: number | null },
  ) =>
    apiFetch<Agency>(`/agencies/${id}`, {
      method: "PATCH",
      body: JSON.stringify(body),
    }),

  updateProfileRole: (id: string, role: Role) =>
    apiFetch<Profile>(`/profiles/${id}/role`, {
      method: "PATCH",
      body: JSON.stringify({ role }),
    }),

  announcementHistory: () => apiFetch<AdminNotification[]>("/notifications", { cache: "no-store" }),
  sendNotification: (body: { title: string; body: string; scheduled_for?: string | null }) =>
    apiFetch<AdminNotification>("/notifications", {
      method: "POST",
      body: JSON.stringify(body),
    }),
  cancelNotification: (id: string) =>
    apiFetch<undefined>(`/notifications/${id}`, { method: "DELETE" }),
}
