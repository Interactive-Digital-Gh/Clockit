"use client"

import { useEffect, useRef, useState } from "react"
import { LoaderCircle, Sparkles } from "lucide-react"
import { api } from "@/lib/api"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import type { InstrumentationPeriod } from "@/lib/instrumentation-types"

type Explanation = { answer: string; generated_at: string }

export function AiInsights({ period, periodLabel, disabled }: { period: InstrumentationPeriod | null; periodLabel: string; disabled: boolean }) {
  const [question, setQuestion] = useState("")
  const [result, setResult] = useState<Explanation | null>(null)
  const [asked, setAsked] = useState("")
  const [error, setError] = useState("")
  const [busy, setBusy] = useState(false)
  const request = useRef<AbortController | null>(null)
  useEffect(() => () => request.current?.abort(), [])

  async function explain(event: React.FormEvent) {
    event.preventDefault()
    if (busy || disabled || !period) return
    const controller = new AbortController()
    request.current = controller
    setBusy(true)
    setError("")
    setResult(null)
    setAsked(question.trim() || "Explain this report and prioritise what we should investigate.")
    try {
      const next = await api.instrumentationInsights(period, question.trim(), controller.signal)
      if (!controller.signal.aborted) setResult(next)
    } catch (err) {
      if (!controller.signal.aborted) setError(err instanceof Error ? err.message : "AI insights couldn’t load. Please try again.")
    } finally {
      if (!controller.signal.aborted) setBusy(false)
    }
  }

  return <Card className="border-brand/20 bg-brand-subtle/30">
    <CardHeader>
      <CardTitle><h2 className="flex items-center gap-2"><Sparkles aria-hidden="true" className="size-5 text-brand" />AI insights</h2></CardTitle>
      <p className="text-sm font-normal leading-relaxed text-muted-foreground">Get a plain-language explanation of the selected period, possible problems, and what to check next.</p>
    </CardHeader>
    <CardContent className="space-y-4">
      <form onSubmit={explain} className="space-y-3">
        <label className="block text-sm font-medium">Ask about this report (optional)
          <textarea value={question} onChange={(event) => setQuestion(event.target.value)} maxLength={1500} disabled={busy || disabled} rows={2} placeholder="Where are people getting stuck, and what should we check first?" className="mt-2 block w-full resize-y rounded-xl border bg-background p-3 text-sm font-normal placeholder:text-muted-foreground disabled:cursor-not-allowed" />
        </label>
        <p className="text-xs leading-relaxed text-muted-foreground">On request, aggregate usage and error counts plus your question are sent to OpenAI. Employee records and raw session trails are excluded. Keep personal details and secrets out of your question.</p>
        <Button disabled={busy || disabled} variant="outline" type="submit">
          {busy ? <LoaderCircle aria-hidden="true" className="mr-2 size-4 animate-spin" /> : <Sparkles aria-hidden="true" className="mr-2 size-4" />}
          {busy ? "Explaining…" : "Explain these insights"}
        </Button>
        {busy && <p role="status" className="text-sm text-muted-foreground">Reading the report. This may take up to a minute.</p>}
      </form>
      {error && <p role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800">{error}</p>}
      {result && <section aria-label="AI explanation" aria-live="polite" className="space-y-3 rounded-xl border bg-background p-4">
        <p className="text-xs text-muted-foreground">{periodLabel} · Report read at {new Date(result.generated_at).toLocaleString()}</p>
        <p className="text-sm font-medium">{asked}</p>
        <p className="whitespace-pre-wrap break-words text-sm leading-relaxed">{result.answer}</p>
        <p className="text-xs text-muted-foreground">AI can make mistakes. Verify suggestions against the report. This explanation does not change the system.</p>
      </section>}
    </CardContent>
  </Card>
}
