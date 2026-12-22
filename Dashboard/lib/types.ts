// Mirrors the shapes in Mobile_App/src/services/attendanceService.ts —
// this dashboard reads the exact same Supabase project/tables.

export interface Agency {
  id: string
  name: string
  logo_version?: string | null
  agency_code: string | null
  address: string | null
  is_active: boolean | null
  network_config: {
    allowed_public_ips?: string[]
    allowed_subnets?: string[]
    description?: string
  } | null
  latitude: number | null
  longitude: number | null
  geofence_radius_m: number | null
}

export type WorkMode = "office" | "remote" | "off_site" | "off"
export type PublicHolidays = Readonly<Record<string, string>>
export interface ShiftHours { start: string; end: string }
export interface WorkPattern { pattern?: "cycle" | "monthly"; starts_on: string; weeks: WorkMode[][]; shift_hours?: ShiftHours | null }
export interface WorkSchedule extends WorkPattern { previous?: WorkPattern[] }
export interface PersonalSchedule {
  work_schedule: WorkSchedule | null
  assignments: Record<string, WorkMode>
  agency: string | null
  public_holidays?: PublicHolidays
}

export interface Employee {
  assignments?: Record<string, WorkMode>
  work_schedule?: WorkSchedule | null
  expected_work_mode?: WorkMode | null
  id: string
  name: string
  email: string | null
  emp_id: string | null
  job_title: string | null
  employment_type?: string | null
  date_join?: string | null
  temporary_access_ends_on?: string | null
  temporary_account_status?: "pending" | "active" | "expired" | "disabled" | null
  ritevizor_linked?: boolean
  agency_id: string | null
  is_active: boolean | null
  agency?: Pick<Agency, "id" | "name"> | null
}

export interface RiteVizorRosterChange {
  source_id: string
  name: string
  email: string
  agency: string
  action: "add" | "update" | "link" | "review"
  fields: Record<string, { before: string | null; after: string }>
  reason: string | null
}

export interface RiteVizorRosterPreview {
  revision: string
  total: number
  unchanged: number
  excluded_companies: Record<string, number>
  changes: RiteVizorRosterChange[]
}

export interface AttendanceSession {
  id: string
  created_at?: string | null
  clock_in_time: string
  clock_out_time: string | null
  verification_method: string
  location_verified: boolean
  verification_source: "office_qr" | "office_ip" | "office_gps" | "office_subnet" | "off_site" | "hr_assisted" | "front_desk_assisted"
  clocked_in_by?: string | null
  clock_in_reason?: string | null
  clock_in_public_ip: string | null
  clock_in_local_ip: string | null
  clock_in_latitude: number | null
  clock_in_longitude: number | null
}

export interface AttendanceRecord {
  id: string
  date: string
  clock_in_time: string
  clock_out_time: string | null
  status: string
  scheduled_start_at?: string | null
  scheduled_end_at?: string | null
  shift_check_ins?: (Pick<AttendanceSession, "clock_in_time" | "location_verified" | "verification_source"> & { scheduled_at: string })[] | null
  late_reason?: string | null
  work_location_note?: string | null
  work_location_note_required?: boolean
  total_hours: number | null
  employee_id: string
  location_verified?: boolean
  verification_source?: AttendanceSession["verification_source"]
  clock_in_public_ip?: string | null
  clock_in_local_ip?: string | null
  clock_in_latitude?: number | null
  clock_in_longitude?: number | null
  employee?: Pick<Employee, "id" | "name" | "email" | "agency" | "work_schedule"> | null
  sessions?: AttendanceSession[]
}

export type Role = "super_admin" | "it" | "hr" | "front_desk" | "employee"

export interface AttendanceQrToken {
  expires_in_seconds?: number | null
  token: string
  created_at: string | null
  rotated_by: string | null
}

export interface AttendanceQrSettings {
  rotation_seconds: number
  updated_by: string | null
  updated_at: string | null
}

export interface Profile {
  is_temporary_staff?: boolean
  id: string
  email: string
  full_name: string | null
  role: Role
  created_at: string | null
  is_traffic_mailbox: boolean
  traffic_coverage?: TrafficCoverage | null
  announcements_enabled?: boolean
  public_holidays?: PublicHolidays
  has_google: boolean
  has_password: boolean
}

export interface TrafficCoverage {
  start_date: string
  end_date: string
}

export interface TrafficDelegation extends TrafficCoverage {
  id: string
  staff_email: string
  staff_name: string | null
}

export type StaffLocation = "office" | "home" | "off_site" | "client_program" | "off"

export interface ScheduleDay {
  day: string
  regular: WorkMode | null
  public_holiday?: string | null
  assignment: StaffLocation | null
  detail: string | null
  revision: number
}
export interface ScheduleWeek {
  days: ScheduleDay[]
  pattern: WorkPattern | null
  version: string
  can_repeat: boolean
}

export interface StaffWorkDay {
  planned_location: StaffLocation | null
  assignment_detail: string | null
  reconciled_location: StaffLocation | null
  reconciliation_note: string | null
  revision: number
}

export interface TrafficEmployee {
  id: string
  name: string
  agency: string
  planned: string
  repeat_label: string | null
  location: string
  schedule_check?: string
  clock_in: string | null
  clock_out: string | null
  status: string | null
  work_location_note?: string | null
  work_location_note_required?: boolean
  work_day: StaffWorkDay
}

export interface TrafficReportEmployee {
  name: string
  agency: string
  on_time: number
  late: number
  missing_days: number
  total_hours: number
}

export interface TrafficReportSummary {
  clock_ins: number
  late_arrivals: number
  missing_days: number
  reconciled_days: number
  employees: TrafficReportEmployee[]
}

export type NotificationStatus = "scheduled" | "sent" | "canceled"

export interface AdminNotification {
  id: string
  title: string
  body: string
  created_by: string
  status: NotificationStatus
  scheduled_for: string | null
  sent_at: string | null
  recipient_count: number | null
  created_at: string
}

export const ADMIN_ROLES: Role[] = ["super_admin", "it", "hr"]
export const USER_MANAGER_ROLES: Role[] = ["super_admin", "it"]
// Roles that may browse other people's attendance. "employee" gets only the
// personal My-attendance view.
export const VIEW_ALL_ROLES: Role[] = ["super_admin", "it", "hr", "front_desk"]
