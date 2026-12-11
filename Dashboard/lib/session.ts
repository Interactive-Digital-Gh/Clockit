// The session ID lets tabs detect account changes. Only the API validates credentials.
export const SESSION_COOKIE = "clockit_session"
export const LEGACY_TOKEN_COOKIE = "clockit_token"

export function loginDestination(next?: string | null) {
  if (!next?.startsWith("/") || next.startsWith("//") || next.includes("\\")) return "/dashboard"
  try {
    const dest = new URL(next, "https://clockit.invalid")
    if (dest.origin !== "https://clockit.invalid" || dest.pathname.startsWith("//") || dest.pathname === "/login") return "/dashboard"
    return dest.pathname + dest.search + dest.hash
  } catch {
    return "/dashboard"
  }
}
