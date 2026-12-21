import { NextRequest, NextResponse } from "next/server"
import { randomUUID } from "node:crypto"
import { LEGACY_TOKEN_COOKIE, SESSION_COOKIE } from "@/lib/session"

const API_URL = process.env.NEXT_PUBLIC_API_URL || "http://localhost:8010"
const REFRESH_COOKIE = "clockit_refresh"
const noStore = { "Cache-Control": "private, no-store" }

function error(status: number, detail: string) {
  return NextResponse.json({ detail }, { status, headers: noStore })
}

export async function POST(request: NextRequest, { params }: { params: Promise<{ action: string }> }) {
  // A cross-origin form cannot set this header. These routes do not allow CORS.
  if (request.headers.get("x-clockit-request") !== "session") return error(403, "Same-origin request required.")
  const { action } = await params
  const cookies = request.cookies
  const secure = request.nextUrl.protocol === "https:" || request.headers.get("x-forwarded-proto")?.split(",")[0].trim() === "https"
  const cookie = { sameSite: "lax" as const, secure, path: "/" }
  const refreshCookie = { ...cookie, httpOnly: true, path: "/api/session" }
  if (action === "logout") {
    const response = new NextResponse(null, { status: 204, headers: noStore })
    response.cookies.set(SESSION_COOKIE, "", { ...cookie, maxAge: 0 })
    response.cookies.set(LEGACY_TOKEN_COOKIE, "", { ...cookie, maxAge: 0 })
    response.cookies.set(REFRESH_COOKIE, "", { ...refreshCookie, maxAge: 0 })
    return response
  }

  let path: string
  let body: string
  if (action === "refresh") {
    const refresh = cookies.get(REFRESH_COOKIE)?.value
    if (!refresh || !cookies.has(SESSION_COOKIE)) return error(401, "Session expired.")
    path = "/auth/refresh"
    body = JSON.stringify({ refresh_token: refresh })
  } else if (action === "google" || action === "password" || action === "setup") {
    const paths = {
      google: "/auth/google/admin",
      password: "/auth/login/password",
      setup: "/auth/temporary/setup",
    }
    path = paths[action]
    body = await request.text()
  } else {
    return error(404, "Unknown session action.")
  }

  try {
    const upstream = await fetch(API_URL + path, {
      method: "POST", headers: { "content-type": "application/json" }, body, cache: "no-store",
      redirect: "error",
    })
    if (!upstream.ok) {
      const result = await upstream.json().catch(() => null)
      return error(upstream.status, typeof result?.detail === "string" ? result.detail : "Session request failed.")
    }
    if (action === "setup") return new NextResponse(null, { status: 204, headers: noStore })
    const tokens = await upstream.json()
    if (typeof tokens.access_token !== "string") return error(502, "Invalid sign-in response.")
    if (action === "refresh") {
      return NextResponse.json({ access_token: tokens.access_token }, { headers: noStore })
    }
    // Use the signed token's original deadline for both cookies. Renewals only issue access tokens.
    const claims = JSON.parse(Buffer.from(tokens.refresh_token.split(".")[1], "base64url").toString())
    if (!Number.isSafeInteger(claims.exp) || claims.exp <= Date.now() / 1000) return error(502, "Invalid session expiry.")
    const expires = new Date(claims.exp * 1000)
    const session = randomUUID()
    const response = NextResponse.json({ access_token: tokens.access_token, session }, { headers: noStore })
    response.cookies.set(SESSION_COOKIE, session, { ...cookie, expires })
    response.cookies.set(REFRESH_COOKIE, tokens.refresh_token, { ...refreshCookie, expires })
    response.cookies.set(LEGACY_TOKEN_COOKIE, "", { ...cookie, maxAge: 0 })
    return response
  } catch {
    return error(502, "Clockit could not reach the sign-in service. Try again.")
  }
}
