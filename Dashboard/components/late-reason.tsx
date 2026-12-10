"use client"

import { useId, useState, type FormEvent } from "react"

import { Button } from "@/components/ui/button"
import { api, ApiError } from "@/lib/api"
import type { AttendanceRecord } from "@/lib/types"

export function LateReason({ record, onSaved }: {
  record: AttendanceRecord
  onSaved: (recordId: string, reason: string) => void
}) {
  const fieldId = useId()
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState("")
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState("")

  async function save(event: FormEvent) {
    event.preventDefault()
    const reason = draft.trim()
    if (!reason || saving) return
    setSaving(true)
    setError("")
    try {
      await api.saveMyLateReason(record.id, reason)
      onSaved(record.id, reason)
      setEditing(false)
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not save your reason. Please try again.")
    } finally {
      setSaving(false)
    }
  }

  if (!editing) {
    return (
      <div className="text-sm text-ink-secondary">
        {record.late_reason && <p className="mb-1 whitespace-pre-wrap wrap-anywhere">Late reason: {record.late_reason}</p>}
        <Button type="button" variant="link" className="px-0" onClick={() => {
          setDraft(record.late_reason ?? "")
          setError("")
          setEditing(true)
        }}>
          {record.late_reason ? "Edit late reason" : "Add a late reason (optional)"}
        </Button>
      </div>
    )
  }

  return (
    <form onSubmit={save} className="grid gap-2 text-left text-sm">
      <label htmlFor={fieldId} className="font-semibold text-ink">Reason for being late (optional)</label>
      <textarea id={fieldId} autoFocus rows={3} maxLength={500} value={draft} disabled={saving}
        onChange={(event) => setDraft(event.target.value)}
        className="w-full resize-y rounded-xl border border-line-strong bg-white px-3 py-2 text-ink focus-visible:outline-brand" />
      {error && <p role="alert" className="text-destructive">{error}</p>}
      <div className="flex gap-2">
        <Button type="submit" size="sm" disabled={saving || !draft.trim()}>{saving ? "Saving…" : "Save reason"}</Button>
        <Button type="button" size="sm" variant="ghost" disabled={saving} onClick={() => setEditing(false)}>Cancel</Button>
      </div>
    </form>
  )
}
