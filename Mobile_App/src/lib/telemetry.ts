/** First-party, anonymous mobile instrumentation. No account data or payloads. */
import { Platform } from 'react-native';

const API_URL = process.env.EXPO_PUBLIC_API_URL ?? '';
const newId = () => 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, c => { const n = Math.floor(Math.random() * 16); return (c === 'x' ? n : (n & 3) | 8).toString(16); });
let reference = newId();
let lastEvent = Date.now();
let page = 'other';
let queue: object[] = [];
let timer: ReturnType<typeof setTimeout> | undefined;
let sending = false;
let minute = 0, count = 0;
const reads = new Map<string, number>();
const screens = new Set(['Home', 'History', 'Profile', 'Login', 'SignUp', 'Scanner', 'Success', 'Onboarding', 'EditProfile', 'Workplace', 'Security', 'HelpSupport', 'NotificationSettings']);

export async function flushMobileTelemetry() {
  clearTimeout(timer);
  if (!API_URL || !queue.length || sending) return;
  sending = true;
  const events = queue.splice(0, 20);
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 5000);
  try { await fetch(`${API_URL}/telemetry/events`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ events }), signal: controller.signal }); }
  catch { /* Drop when offline; do not hold up attendance or build an offline log. */ }
  finally { clearTimeout(timeout); sending = false; if (queue.length) timer = setTimeout(() => void flushMobileTelemetry(), 3000); }
}
function emit(event: string, feature = 'general', flow_id?: string, error?: unknown, status?: number, elapsed_ms?: number, route = 'other') {
  try {
    if (!API_URL || queue.length >= 100) return;
    const now = Date.now();
    if (Math.floor(now / 60000) !== minute) { minute = Math.floor(now / 60000); count = 0; }
    if (++count > 180) return;
    if (now - lastEvent > 30 * 60000) reference = newId();
    lastEvent = now;
    const code = error instanceof Error && ['TypeError','ReferenceError','SyntaxError','RangeError','ApiError','Error'].includes(error.name) ? error.name : 'unknown';
    queue.push({ id: newId(), session_id: reference, flow_id, source: 'mobile', event, page, feature, code, status: status && status >= 100 && status <= 599 ? status : undefined, elapsed_ms: elapsed_ms == null ? undefined : Math.min(3600000, Math.max(0, Math.round(elapsed_ms))), route, frames: [], browser: 'native', device: Platform.OS === 'ios' ? 'iOS' : Platform.OS === 'android' ? 'Android' : 'other', build: (process.env.EXPO_PUBLIC_BUILD_ID ?? 'mobile').replace(/[^a-zA-Z0-9._-]/g, '').slice(0, 40) || 'mobile' });
    if (!sending) { clearTimeout(timer); timer = setTimeout(() => void flushMobileTelemetry(), queue.length >= 10 ? 0 : 3000); }
  } catch { /* Best effort. */ }
}
let entered = Date.now();
export function recordMobileScreen(name: string | undefined) {
  if (page !== 'other') emit('page_exit', 'general', undefined, undefined, undefined, Date.now() - entered);
  page = name && screens.has(name) ? `/mobile/${name}` : 'other';
  entered = Date.now();
  emit('page_view');
}
export function pauseMobileScreen() {
  if (page !== 'other') emit('page_exit', 'general', undefined, undefined, undefined, Date.now() - entered);
  page = 'other';
  void flushMobileTelemetry();
}
const routes: Record<string, string> = { '/auth/google/employee': 'sign_in_google', '/attendance/clock-in': 'clock_in', '/attendance/clock-out': 'clock_out', '/attendance/me/today': 'attendance', '/employees/me': 'employees', '/agencies/me': 'agencies', '/issues': 'issue_report' };
export function mobileAction(path: string, method = 'GET') {
  const safe = path.split(/[?#]/)[0];
  const feature = safe === '/attendance/me/history' ? 'attendance' : routes[safe];
  if (!feature) return (_error?: unknown, _status?: number) => {};
  if (method === 'GET') {
    const key = `${page}:${feature}`;
    if (Date.now() - (reads.get(key) ?? 0) > 30000) { if (reads.size > 100) reads.clear(); reads.set(key, Date.now()); emit('feature_used', feature, undefined, undefined, undefined, undefined, safe); }
    return (error?: unknown, status?: number) => { if (error) emit('api_failed', feature, undefined, error, status, undefined, safe); };
  }
  const flow = newId(), started = Date.now();
  emit('action_started', feature, flow, undefined, undefined, undefined, safe);
  const timeout = setTimeout(() => emit('action_stalled', feature, flow, undefined, undefined, Date.now() - started, safe), 30000);
  return (error?: unknown, status?: number) => { clearTimeout(timeout); emit(error ? 'action_failed' : 'action_success', feature, flow, error, status, Date.now() - started, safe); };
}
export function installMobileErrorTracking() {
  const runtime = globalThis as typeof globalThis & { ErrorUtils?: { getGlobalHandler: () => ((error: Error, fatal?: boolean) => void); setGlobalHandler: (handler: (error: Error, fatal?: boolean) => void) => void } };
  const utils = runtime.ErrorUtils;
  if (!utils?.getGlobalHandler || !utils.setGlobalHandler) return () => {};
  const previous = utils.getGlobalHandler();
  const handler = (error: Error, fatal?: boolean) => { emit('javascript_error', 'general', undefined, error); void flushMobileTelemetry(); previous(error, fatal); };
  utils.setGlobalHandler(handler);
  return () => { if (utils.getGlobalHandler() === handler) utils.setGlobalHandler(previous); };
}
