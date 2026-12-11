"use client"

import { useId, useState, type FormEvent } from "react"

import { Button } from "@/components/ui/button"
import { api, ApiError } from "@/lib/api"
import type { AttendanceRecord } from "@/lib/types"

export function WorkLocationNote({ record, onSaved }: {
  record: AttendanceRecord
  onSaved: (recordId: string, note: string | null) => void
}) {
  const fieldId = useId()
  const [draft, setDraft] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState("")
  const note = record.work_location_note ?? null
  const required = record.work_location_note_required === true
  const pending = required && !note
  const nextNote = draft?.trim() || null
  const canSave = !saving && nextNote !== note && (!required || !!nextNote)

  async function save(event: FormEvent) {
    event.preventDefault()
    if (!canSave) return
    setSaving(true)
    setError("")
    try {
      await api.saveWorkLocationNote(record.id, nextNote)
      onSaved(record.id, nextNote)
      setDraft(null)
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not save your note. Please try again.")
    } finally {
      setSaving(false)
    }
  }

  // The dashboard can ship before the API adds support for work location notes.
  if (record.work_location_note_required === undefined) return null

  if (draft === null && !pending) {
    return (
      <div className="text-sm text-ink-secondary">
        {note && <p className="whitespace-pre-wrap wrap-anywhere">Work location note · {note}</p>}
        <Button type="button" variant="link" className="px-0" onClick={() => {
          setError("")
          setDraft(note ?? "")
        }}>
          {note ? "Edit work location note" : "Add a work location note (optional)"}
        </Button>
      </div>
    )
  }

  return (
    <form onSubmit={save} className="grid gap-2 text-left text-sm">
      <label htmlFor={fieldId} className="font-semibold text-ink">Work location note ({required ? "required" : "optional"})</label>
      {pending && <p id={`${fieldId}-help`} className="text-ink-secondary">You were scheduled to work at the office. Tell us where you’re working and why.</p>}
      <textarea id={fieldId} autoFocus={draft !== null && !pending} rows={3} maxLength={500} value={draft ?? ""} disabled={saving}
        required={required} aria-describedby={pending ? `${fieldId}-help` : undefined}
        placeholder={required ? "Where are you working, and why?" : "Where are you working today?"}
        onChange={(event) => setDraft(event.target.value)}
        className="w-full resize-y rounded-xl border border-line-strong bg-white px-3 py-2 text-ink focus-visible:outline-brand" />
      {error && <p role="alert" className="text-destructive">{error}</p>}
      <div className="flex gap-2">
        <Button type="submit" size="sm" disabled={!canSave}>
          {saving ? "Saving…" : "Save note"}
        </Button>
        {!pending && <Button type="button" size="sm" variant="ghost" disabled={saving} onClick={() => setDraft(null)}>Cancel</Button>}
      </div>
    </form>
  )
}
