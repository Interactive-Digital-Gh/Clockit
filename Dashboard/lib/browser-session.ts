import { startTelemetryAction } from "@/lib/client-diagnostics"
import { LEGACY_TOKEN_COOKIE, SESSION_COOKIE } from "@/lib/session"

export class ApiError extends Error {
  constructor(message: string, public status: number) {
    super(message)
  }
}

export async function checkResponse(res: Response) {
  if (!res.ok) {
    const body = await res.json().catch(() => null)
    throw new ApiError(typeof body?.detail === "string" ? body.detail : res.statusText, res.status)
  }
  return res
}

function cookie(name: string) {
  if (typeof document === "undefined") return null
  return document.cookie.split("; ").find(entry => entry.startsWith(name + "="))?.slice(name.length + 1) || null
}

async function sessionRequest(action: string, body?: object) {
  const response = await fetch("/api/session/" + action, {
    method: "POST", mode: "same-origin", cache: "no-store",
    headers: { "content-type": "application/json", "x-clockit-request": "session" },
    body: body && JSON.stringify(body),
  })
  return checkResponse(response)
}

// The refresh credential stays in an HttpOnly cookie. Short-lived access tokens
// live in this tab and are always associated with the current sign-in.
let cached: { session: string; token: string } | null = null
let renewing: { session: string; result: Promise<string> } | null = null

export async function signIn(method: "password" | "google", body: object) {
  const done = startTelemetryAction(method === "google" ? "sign_in_google" : "sign_in_password")
  try {
    const { session, access_token } = await (await sessionRequest(method, body)).json()
    cached = { session, token: access_token }
    done()
    return access_token as string
  } catch (error) {
    done(error, error instanceof ApiError ? error.status : undefined)
    throw error
  }
}

export async function signOut() {
  await sessionRequest("logout")
  cached = null
}

export async function setupTemporaryStaff(email: string, temporary_password: string, new_password: string) {
  await sessionRequest("setup", { email, temporary_password, new_password })
}

function expireSession(session: string | null, legacy: string | null): never {
  if (typeof window !== "undefined" && cookie(SESSION_COOKIE) === session && cookie(LEGACY_TOKEN_COOKIE) === legacy) {
    document.cookie = SESSION_COOKIE + "=; Path=/; Max-Age=0; SameSite=Lax"
    document.cookie = LEGACY_TOKEN_COOKIE + "=; Path=/; Max-Age=0; SameSite=Lax"
    cached = null
    if (window.location.pathname !== "/login") {
      window.location.replace("/login?next=" + encodeURIComponent(window.location.pathname + window.location.search))
    }
  }
  throw new ApiError("Session expired — please sign in again.", 401)
}

function renew(session: string): Promise<string> {
  if (renewing?.session === session) return renewing.result
  const result: Promise<string> = sessionRequest("refresh").then(res => res.json()).then(({ access_token }) => {
    if (cookie(SESSION_COOKIE) !== session) throw new ApiError("Your sign-in changed. Reopen this page.", 409)
    cached = { session, token: access_token }
    return access_token as string
  }).catch((error: unknown) => {
    if (error instanceof ApiError && error.status === 401) expireSession(session, null)
    throw error
  }).finally(() => {
    if (renewing?.result === result) renewing = null
  })
  renewing = { session, result }
  return result
}

export async function authenticatedRequest(send: (token: string | null) => Promise<Response>) {
  const session = cookie(SESSION_COOKIE)
  const legacy = cookie(LEGACY_TOKEN_COOKIE)
  const token = session ? (cached?.session === session ? cached.token : await renew(session)) : legacy
  if (!token) expireSession(session, legacy)
  let response = await send(token)
  if (response.status === 401 && session && cookie(SESSION_COOKIE) === session) {
    // A concurrent request may already have replaced the rejected access token.
    const fresh = cached?.session === session && cached.token !== token ? cached.token : await renew(session)
    response = await send(fresh)
  }
  if (response.status === 401) expireSession(session, legacy)
  return response
}
