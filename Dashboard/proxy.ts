import { NextResponse, type NextRequest } from "next/server"
import { LEGACY_TOKEN_COOKIE, SESSION_COOKIE, loginDestination } from "@/lib/session"

// /kiosk is the front-desk QR display — it's meant to run on a screen that
// never logs in, so it stays outside the auth gate entirely.
const PUBLIC_ROUTES = ["/login", "/kiosk", "/api/client-events", "/api/session"]

export function proxy(request: NextRequest) {
  const signedIn = request.cookies.has(SESSION_COOKIE) || request.cookies.has(LEGACY_TOKEN_COOKIE)
  const { pathname } = request.nextUrl
  const isPublicRoute = PUBLIC_ROUTES.some((route) => pathname === route || pathname.startsWith(route + "/"))

  if (!signedIn && !isPublicRoute) {
    const url = request.nextUrl.clone()
    const next = pathname + request.nextUrl.search
    url.pathname = "/login"
    url.search = `?next=${encodeURIComponent(next)}`
    return NextResponse.redirect(url)
  }

  if (signedIn && pathname === "/login") {
    return NextResponse.redirect(new URL(loginDestination(request.nextUrl.searchParams.get("next")), request.url))
  }

  return NextResponse.next()
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)"],
}
