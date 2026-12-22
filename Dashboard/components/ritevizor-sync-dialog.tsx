"use client"

import { useState } from "react"
import { Loader2, RefreshCw } from "lucide-react"
import { toast } from "sonner"

import { Button } from "@/components/ui/button"
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog"
import { TonePill } from "@/components/ui/section-card"
import { api, ApiError } from "@/lib/api"
import type { RiteVizorRosterChange, RiteVizorRosterPreview } from "@/lib/types"
import { pluralize } from "@/lib/utils"

const labels: Record<RiteVizorRosterChange["action"], string> = {
  add: "New employee",
  update: "Update",
  link: "Link employee",
  review: "Needs review",
}

const fieldLabels: Record<string, string> = { name: "Name", email: "Work email", job_title: "Job title" }

export function RiteVizorSyncDialog({ onApplied }: { onApplied: () => Promise<void> }) {
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState<"preview" | "apply" | null>(null)
  const [preview, setPreview] = useState<RiteVizorRosterPreview | null>(null)
  const [error, setError] = useState("")
  const [applied, setApplied] = useState(false)

  async function loadPreview() {
    setBusy("preview")
    setError("")
    setPreview(null)
    setApplied(false)
    try {
      setPreview(await api.previewRiteVizorRoster())
    } catch (cause) {
      setError(cause instanceof ApiError ? cause.message : "Could not load the RiteVizor directory. Try again.")
    } finally {
      setBusy(null)
    }
  }

  const actionable = preview?.changes.filter((row) => row.action !== "review").length ?? 0
  const review = preview ? preview.changes.length - actionable : 0
  const staff = pluralize(actionable, "employee", "employees")

  async function apply() {
    if (!preview || !actionable) return
    setBusy("apply")
    setError("")
    try {
      await api.applyRiteVizorRoster(preview.revision)
      setApplied(true)
      toast.success(`${actionable} ${staff} synced from RiteVizor.`)
      await onApplied().catch(() => toast.warning("Sync complete. Reload the page to refresh the roster."))
    } catch (cause) {
      setError(cause instanceof ApiError ? cause.message : "Could not apply the RiteVizor updates. Try again.")
    } finally {
      setBusy(null)
    }
  }

  return (
    <Dialog open={open} onOpenChange={(next) => {
      if (busy) return
      setOpen(next)
      if (next) void loadPreview()
    }}>
      <DialogTrigger render={<Button variant="outline" />}>
        <RefreshCw aria-hidden="true" /> Sync from RiteVizor
      </DialogTrigger>
      <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-[660px]">
        <DialogHeader>
          <DialogTitle>Sync employees from RiteVizor</DialogTitle>
          <DialogDescription>Review new staff, work email and profile changes before applying them to Clockit.</DialogDescription>
        </DialogHeader>
        {busy === "preview" && (
          <p role="status" className="flex items-center gap-2 py-5 text-sm text-ink-secondary">
            <Loader2 className="size-4 animate-spin" aria-hidden="true" /> Checking the RiteVizor directory…
          </p>
        )}
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        {preview && (
          <div className="grid gap-4 text-sm">
            <p role="status" className="flex flex-wrap gap-2">
              <TonePill tone="info">{preview.total} in RiteVizor</TonePill>
              <TonePill tone="success">{actionable} {applied ? "synced" : "ready to sync"}</TonePill>
              <TonePill tone="neutral">{preview.unchanged} unchanged</TonePill>
              {review > 0 && <TonePill tone="warning">{review} to review</TonePill>}
            </p>
            {preview.changes.length > 0 ? (
              <ul aria-label="Staff changes" className="divide-y divide-line rounded-xl border border-line">
                {preview.changes.map((row) => (
                  <li key={row.source_id} className="grid gap-2 p-3">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="min-w-0 wrap-anywhere">
                        <p className="font-semibold text-ink">{row.name}</p>
                        <p className="text-ink-secondary">{row.email} · {row.agency}</p>
                      </div>
                      <TonePill tone={row.action === "review" ? "warning" : "neutral"}>{labels[row.action]}</TonePill>
                    </div>
                    {row.reason && <p className="text-ink-secondary">{row.reason}</p>}
                    {Object.keys(row.fields).length > 0 && (
                      <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-xs text-ink-secondary">
                        {Object.entries(row.fields).map(([field, value]) => (
                          <div key={field} className="contents">
                            <dt>{fieldLabels[field]}</dt>
                            <dd className="min-w-0 wrap-anywhere">
                              {value.before && <><span>{value.before}</span><span aria-hidden="true"> → </span></>}
                              <span className="font-medium text-ink">{value.after}</span>
                            </dd>
                          </div>
                        ))}
                      </dl>
                    )}
                  </li>
                ))}
              </ul>
            ) : <p className="text-ink-secondary">No staff updates to apply.</p>}
            {Object.keys(preview.excluded_companies).length > 0 && (
              <div className="rounded-xl border border-line bg-canvas p-3">
                <p className="font-medium">Companies without a matching Clockit agency</p>
                <p className="mt-1 text-ink-secondary">
                  {Object.entries(preview.excluded_companies).map(([company, count]) => `${company} (${count})`).join(", ")}
                </p>
              </div>
            )}
          </div>
        )}
        <DialogFooter>
          <DialogClose render={<Button variant="outline" disabled={!!busy} />}>Close</DialogClose>
          {!applied && <Button variant="outline" disabled={!!busy} onClick={loadPreview}>Refresh preview</Button>}
          {!applied && actionable > 0 && (
            <Button className="btn-action" disabled={!!busy} onClick={apply}>
              {busy === "apply" ? "Applying…" : `Sync ${actionable} ${staff}`}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
