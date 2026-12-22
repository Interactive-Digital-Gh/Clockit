// API client for the Clockit backend. Replaces the direct Supabase access the
// app used to do. Auth is a bearer JWT kept in AsyncStorage.
import AsyncStorage from '@react-native-async-storage/async-storage';
import { mobileAction } from './telemetry';

// Set EXPO_PUBLIC_API_URL in Mobile_App/.env (e.g. https://clockit-api.yourdomain
// in prod, or http://<your-laptop-LAN-IP>:8010 for local testing on the phone).
const API_URL = process.env.EXPO_PUBLIC_API_URL ?? '';
const TOKEN_KEY = '@attendance:token';
const REFRESH_KEY = '@attendance:refresh_token';

export type IssueCategory = 'general' | 'technical' | 'missed_scan' | 'late_arrival' | 'time_correction';

export class ApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

export async function setToken(token: string) {
  await AsyncStorage.setItem(TOKEN_KEY, token);
}
export async function getToken() {
  return AsyncStorage.getItem(TOKEN_KEY);
}
export async function clearToken() {
  await AsyncStorage.multiRemove([TOKEN_KEY, REFRESH_KEY]);
}

// Access tokens expire after 12h; the refresh token (90 days) silently mints
// a new one on the first 401 so users don't get logged out mid-week. Shared
// promise so concurrent 401s trigger a single refresh.
let refreshInFlight: Promise<string | null> | null = null;

async function refreshAccessToken(): Promise<string | null> {
  const refresh = await AsyncStorage.getItem(REFRESH_KEY);
  if (!refresh) return null;
  try {
    const res = await fetch(`${API_URL}/auth/refresh`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ refresh_token: refresh }),
    });
    if (!res.ok) return null;
    const { access_token } = await res.json();
    await setToken(access_token);
    return access_token;
  } catch {
    return null;
  }
}

async function performApiFetch<T>(
  path: string,
  options: RequestInit = {},
  { authenticated = true, retry = true } = {},
): Promise<T> {
  if (!API_URL) {
    throw new ApiError('EXPO_PUBLIC_API_URL is not set — point it at the backend.', 0);
  }
  const token = authenticated ? await getToken() : null;
  const res = await fetch(`${API_URL}${path}`, {
    ...options,
    headers: {
      'content-type': 'application/json',
      ...(token ? { authorization: `Bearer ${token}` } : {}),
      ...(options.headers ?? {}),
    },
  });

  if (res.status === 401 && retry && token) {
    refreshInFlight = refreshInFlight ?? refreshAccessToken();
    const renewed = await refreshInFlight;
    refreshInFlight = null;
    if (renewed) return performApiFetch<T>(path, options, { retry: false });
  }

  if (!res.ok) {
    let detail = res.statusText;
    try {
      const body = await res.json();
      if (typeof body?.detail === 'string') detail = body.detail;
    } catch {
      // non-JSON error body — keep statusText
    }
    throw new ApiError(detail, res.status);
  }

  if (res.status === 204) return undefined as T;
  return (await res.json()) as T;
}

async function apiFetch<T>(path: string, options: RequestInit = {}, authOptions: { authenticated?: boolean; retry?: boolean } = {}): Promise<T> {
  const done = mobileAction(path, options.method ?? 'GET');
  try { const value = await performApiFetch<T>(path, options, authOptions); done(); return value; }
  catch (error) { done(error, error instanceof ApiError ? error.status : undefined); throw error; }
}

// --- Response shapes (subset of the backend schemas) ------------------------
export interface ApiEmployee {
  id: string;
  name: string;
  email: string | null;
  emp_id: string | null;
  job_title: string | null;
  employment_type: string | null;
  date_join: string | null;
  agency_id: string | null;
  is_active: boolean;
  agency: { id: string; name: string } | null;
}

export interface ApiAgency {
  id: string;
  name: string;
  agency_code: string | null;
  address: string | null;
  network_config: {
    allowed_public_ips?: string[];
    allowed_subnets?: string[];
    description?: string;
  } | null;
  latitude: number | null;
  longitude: number | null;
  geofence_radius_m: number | null;
}

export interface ApiAttendance {
  id: string;
  date: string;
  clock_in_time: string;
  clock_out_time: string | null;
  status: string;
  scheduled_start_at?: string | null;
  scheduled_end_at?: string | null;
  shift_check_ins?: { scheduled_at: string; clock_in_time: string; location_verified: boolean }[] | null;
  work_location_note?: string | null;
  work_location_note_required?: boolean;
  total_hours: number | null;
  location_verified: boolean;
  verification_source: string;
  sessions?: { clock_in_time: string; clock_out_time: string | null; location_verified: boolean }[];
}

async function loginEmployee(path: string, credentials: Record<string, string>) {
  const { access_token, refresh_token } = await apiFetch<{
    access_token: string;
    refresh_token?: string;
  }>(path, {
    method: 'POST',
    body: JSON.stringify(credentials),
  }, { authenticated: false });

  if (refresh_token) {
    await AsyncStorage.multiSet([[TOKEN_KEY, access_token], [REFRESH_KEY, refresh_token]]);
  } else {
    await AsyncStorage.removeItem(REFRESH_KEY);
    await setToken(access_token);
  }
  return access_token;
}

export const api = {
  issueOptions: () => apiFetch<{ attendance_available: boolean }>('/issues/options', { cache: 'no-store' }),
  reportIssue: (details: string, category: IssueCategory) =>
    apiFetch<void>('/issues', {
      method: 'POST',
      body: JSON.stringify({ details, source: 'Mobile app', category }),
    }),
  /** Exchange a Google ID token (from native Google Sign-In) for our JWT. */
  googleLoginEmployee: (idToken: string) =>
    loginEmployee('/auth/google/employee', { id_token: idToken }),
  passwordLoginEmployee: (email: string, password: string) =>
    loginEmployee('/auth/login/password/employee', { email, password }),
  /** Active attendance QR token — the scanner validates scans against this. */
  getAttendanceQr: () => apiFetch<{ token: string }>('/attendance/qr/current'),
  getMyEmployee: () => apiFetch<ApiEmployee>('/employees/me'),
  updateMe: (fields: { name?: string; job_title?: string }) =>
    apiFetch<ApiEmployee>('/employees/me', {
      method: 'PATCH',
      body: JSON.stringify(fields),
    }),
  getMyAgency: () => apiFetch<ApiAgency>('/agencies/me'),
  todayAttendance: () => apiFetch<ApiAttendance | null>('/attendance/me/today'),
  history: (limit = 30) => apiFetch<ApiAttendance[]>(`/attendance/me/history?limit=${limit}`),
  clockIn: (
    localIp: string | null,
    location?: { latitude: number; longitude: number; accuracyM: number | null } | null,
    qrToken?: string,
    shiftCheckIn = false,
  ) =>
    apiFetch<ApiAttendance>('/attendance/clock-in', {
      method: 'POST',
      body: JSON.stringify({
        qr_token: qrToken,
        shift_check_in: shiftCheckIn,
        local_ip: localIp,
        latitude: location?.latitude ?? null,
        longitude: location?.longitude ?? null,
        location_accuracy_m: location?.accuracyM ?? null,
      }),
    }),
  clockOut: () => apiFetch<ApiAttendance>('/attendance/clock-out', { method: 'POST' }),
  saveWorkLocationNote: (recordId: string, note: string | null) =>
    apiFetch<void>(`/attendance/records/${recordId}/work-location-note`, {
      method: 'PUT',
      body: JSON.stringify({ note }),
    }),
  registerPushToken: (token: string, platform: string) =>
    apiFetch<void>('/notifications/push-token', {
      method: 'POST',
      body: JSON.stringify({ token, platform }),
    }),
  clearToken,
};
