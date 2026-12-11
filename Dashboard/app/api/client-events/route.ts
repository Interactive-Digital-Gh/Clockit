/** Same-origin relay. Events contain no cookies, authorization, or request data. */
export async function POST(request: Request) {
  if (request.headers.get("x-clockit-telemetry") !== "1") return new Response(null, { status: 403 })
  const origin = request.headers.get("origin")
  try {
    if (!origin || new URL(origin).host !== request.headers.get("host")) return new Response(null, { status: 403 })
  } catch { return new Response(null, { status: 403 }) }
  const reader = request.body?.getReader()
  if (!reader) return new Response(null, { status: 400 })
  const chunks: Uint8Array[] = []
  let size = 0
  while (true) {
    const { done, value } = await reader.read()
    if (done) break
    size += value.length
    if (size > 32768) { await reader.cancel(); return new Response(null, { status: 413 }) }
    chunks.push(value)
  }
  const body = new Uint8Array(size)
  let offset = 0
  for (const chunk of chunks) { body.set(chunk, offset); offset += chunk.length }
  try {
    // Validation, rate limits, redaction and storage all live on the API.
    const response = await fetch(`${process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:8010"}/telemetry/events`, { method: "POST", headers: { "content-type": "application/json", "x-forwarded-for": request.headers.get("x-forwarded-for")?.split(",")[0] ?? "unknown" }, body, cache: "no-store", signal: AbortSignal.timeout(4000) })
    return new Response(null, { status: response.status, headers: { "Cache-Control": "no-store" } })
  } catch { return new Response(null, { status: 503 }) }
}
