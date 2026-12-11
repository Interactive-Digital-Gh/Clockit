import { diagnosticPage, type DiagnosticEvent, type TelemetryFeature, telemetryRoute } from "./telemetry-contract"
export { diagnosticEvents, diagnosticPage } from "./telemetry-contract"

type Event = { id: string; session_id: string; flow_id?: string; source: "web"; event: DiagnosticEvent; page: string; feature: TelemetryFeature; code: string; route: string; status?: number; elapsed_ms?: number; device: string; browser: string; build: string; frames: string[] }
let session: { id: string; last: number } | undefined
let queue: Event[] = []
let timer: ReturnType<typeof setTimeout> | undefined
let sending = false
let retries = 0
let budget = { minute: 0, count: 0 }
const used = new Map<string, number>()
const uuid = () => globalThis.crypto?.randomUUID?.() ?? "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (c) => {
  const n = Math.floor(Math.random() * 16)
  return (c === "x" ? n : (n & 3) | 8).toString(16)
})
export function diagnosticReference() {
  const now = Date.now()
  if (!session) {
    try { session = JSON.parse(sessionStorage.getItem("clockit_telemetry") ?? "null") ?? undefined } catch { /* Memory-only when storage is blocked. */ }
  }
  if (!session || now - session.last > 30 * 60_000 || !/^[0-9a-f-]{36}$/.test(session.id)) session = { id: uuid(), last: now }
  session.last = now
  try { sessionStorage.setItem("clockit_telemetry", JSON.stringify(session)) } catch { /* No tracking dependency on storage access. */ }
  return session.id
}

export async function flushTelemetry() {
  clearTimeout(timer)
  if (sending || !queue.length) return
  sending = true
  const batch = queue.splice(0, 20)
  const controller = new AbortController()
  const timeout = setTimeout(() => controller.abort(), 5000)
  try {
    const response = await fetch("/api/client-events", { method: "POST", credentials: "omit", keepalive: true, headers: { "content-type": "application/json", "x-clockit-telemetry": "1" }, body: JSON.stringify({ events: batch }), signal: controller.signal })
    if (response.status >= 500 || response.status === 429) throw new Error("retry")
    retries = 0
  } catch {
    if (retries++ < 1) queue = [...batch, ...queue].slice(0, 100)
  } finally {
    clearTimeout(timeout)
    sending = false
    if (queue.length) timer = setTimeout(() => void flushTelemetry(), retries ? 10_000 : 2000)
  }
}

export function emitTelemetry(event: DiagnosticEvent, options: { feature?: TelemetryFeature; flow?: string; error?: unknown; status?: number; duration?: number; route?: string; page?: string } = {}) {
  try {
    // Track this page like any other. Telemetry API calls are excluded at
    // apiFeature/record_api, so page-level suppression would only break flows.
    if (typeof window === "undefined") return
    const minute = Math.floor(Date.now() / 60_000)
    if (minute !== budget.minute) budget = { minute, count: 0 }
    if (++budget.count > 180 || queue.length >= 100) return
    const ua = navigator.userAgent
    const name = options.error instanceof Error ? options.error.name : "unknown"
    const frames = options.error instanceof Error ? (options.error.stack?.match(/\/_next\/static\/[^\s)?:]+(?::\d+(?::\d+)?)?/g) ?? []).filter((v) => v.length < 200).slice(0, 5) : []
    queue.push({ id: uuid(), session_id: diagnosticReference(), flow_id: options.flow, source: "web", event, page: diagnosticPage(options.page ?? window.location.pathname), feature: options.feature ?? "general", code: ["TypeError", "ReferenceError", "SyntaxError", "RangeError", "ChunkLoadError", "Error", "ApiError"].includes(name) ? name : "unknown", frames, route: telemetryRoute(options.route ?? ""), status: options.status, elapsed_ms: options.duration === undefined ? undefined : Math.min(3_600_000, Math.max(0, Math.round(options.duration))), build: process.env.NEXT_PUBLIC_BUILD_ID ?? "development", device: /iPhone|iPad/.test(ua) ? "iOS" : /Android/.test(ua) ? "Android" : "desktop", browser: /Edg\//.test(ua) ? "Edge" : /Chrome|CriOS/.test(ua) ? "Chrome" : /Firefox|FxiOS/.test(ua) ? "Firefox" : /Safari/.test(ua) ? "Safari" : "other" })
    if (!sending) { clearTimeout(timer); timer = setTimeout(() => void flushTelemetry(), queue.length >= 10 ? 0 : 2000) }
  } catch { /* Instrumentation must never break the product. */ }
}
export function reportDiagnostic(event: DiagnosticEvent, error?: unknown, status?: number) { emitTelemetry(event, { error, status }) }
export function trackFeature(feature: TelemetryFeature, route = "") {
  const key = `${window.location.pathname}:${feature}`
  if (Date.now() - (used.get(key) ?? 0) < 30_000) return
  if (used.size > 100) used.clear()
  used.set(key, Date.now())
  emitTelemetry("feature_used", { feature, route })
}
export function startTelemetryAction(feature: TelemetryFeature, route = "", page = typeof window !== "undefined" ? window.location.pathname : "other") {
  if (typeof window === "undefined") return Object.assign(() => {}, { cancel: () => {} })
  let flow: string
  try { flow = uuid() } catch { return Object.assign(() => {}, { cancel: () => {} }) }
  const start = performance.now()
  emitTelemetry("action_started", { feature, route, page, flow })
  const slow = setTimeout(() => emitTelemetry("action_stalled", { feature, route, page, flow, duration: performance.now() - start }), 30_000)
  let finished = false
  const finish = (error?: unknown, status?: number) => {
    if (finished) return
    finished = true
    clearTimeout(slow)
    emitTelemetry(error ? "action_failed" : "action_success", { feature, route, page, flow, error, status, duration: performance.now() - start })
  }
  return Object.assign(finish, { cancel: () => {
    if (finished) return
    finished = true
    clearTimeout(slow)
    emitTelemetry("action_cancelled", { feature, route, page, flow, duration: performance.now() - start })
  } })
}
let navigation: { finish: ReturnType<typeof startTelemetryAction>; target: string } | undefined
export function trackNavigation(path: string) {
  navigation?.finish.cancel()
  navigation = { target: new URL(path, window.location.origin).pathname, finish: startTelemetryAction("navigation", "", new URL(path, window.location.origin).pathname) }
}
export function recordPage(path: string) {
  if (navigation?.target === path) { navigation.finish(); navigation = undefined }
  emitTelemetry("page_view", { page: path })
}
