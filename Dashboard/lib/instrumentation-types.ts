export type InstrumentationDateRange = { date_from: string; date_to: string }
export type InstrumentationPeriod = { days: number } | InstrumentationDateRange

export interface InstrumentationReport {
  capture_enabled: boolean
  generated_at: string; days: number; retention_days: number
  period_start?: string
  period_end?: string
  overview: { distinct_users?: number; staff_users?: number; admin_users?: number; first_user_event?: string | null; api_requests: number; server_errors: number; sessions: number; page_views: number; error_events: number; affected_sessions: number; first_event: string | null }
  pages: { page: string; views: number; sessions: number; errors: number; affected_sessions: number; average_active_ms: number | null }[]
  features: { feature: string; sessions: number; uses: number; attempts: number; completed: number; failed: number; p95_ms: number | null }[]
  flows: { feature: string; attempts: number; completed: number; failed: number; incomplete: number; slow: number; cancelled: number }[]
  errors: { page: string; feature: string; event: string; code: string; status: number | null; device: string; browser: string; build: string; count: number; sessions: number; last_seen: string; reference: string | null }[]
  api_routes: { route: string; requests: number; server_errors: number; client_errors: number; p95_ms: number | null }[]
  trend: { users?: number | null; day: string; views: number; errors: number; server_errors: number }[]
  devices: { device: string; browser: string; sessions: number; affected_sessions: number }[]
}
export interface InstrumentationSessionEvent { created_at: string; event: string; page: string; feature: string; code: string; status: number | null; elapsed_ms: number | null; device: string; browser: string; build: string; frames: string[] }
