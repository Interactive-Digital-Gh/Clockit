"use client"

import { useState } from "react"
import { ImagePlus } from "lucide-react"
import { toast } from "sonner"

import { AgencyLogo } from "@/components/agency-logo"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { api } from "@/lib/api"
import type { Agency } from "@/lib/types"

export function EditAgencyLogoDialog({ agency, onSaved }: { agency: Agency; onSaved: (agency: Agency) => void }) {
  const [open, setOpen] = useState(false)
  const [file, setFile] = useState<File | null>(null)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState("")

  function changeOpen(next: boolean) {
    if (saving) return
    setOpen(next)
    if (!next) {
      setFile(null)
      setError("")
    }
  }

  async function save(replacement: File | null) {
    setSaving(true)
    setError("")
    try {
      const updated = replacement
        ? await api.uploadAgencyLogo(agency.id, replacement)
        : await api.removeAgencyLogo(agency.id)
      onSaved(updated)
      toast.success(replacement ? "Company logo saved" : "Company logo removed")
      setFile(null)
      setOpen(false)
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Unable to update the company logo.")
    } finally {
      setSaving(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={changeOpen}>
      <DialogTrigger render={<Button variant="outline" size="sm" />}>
        <ImagePlus /> Logo
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{agency.name} logo</DialogTitle>
          <DialogDescription>Choose a PNG, JPEG or WebP image up to 1 MB.</DialogDescription>
        </DialogHeader>
        {agency.logo_version && (
          <AgencyLogo key={agency.logo_version} agencyId={agency.id} alt={`${agency.name} logo`} className="h-14 w-auto max-w-36 object-contain" />
        )}
        <form className="space-y-4" onSubmit={(event) => { event.preventDefault(); if (file) void save(file) }}>
          <div className="grid gap-2">
            <Label htmlFor={`agency-logo-${agency.id}`}>Logo image</Label>
            <Input
              id={`agency-logo-${agency.id}`}
              type="file"
              accept="image/png,image/jpeg,image/webp"
              disabled={saving}
              onChange={(event) => {
                const selected = event.currentTarget.files?.[0] ?? null
                const tooLarge = selected !== null && selected.size > 1024 * 1024
                setFile(tooLarge ? null : selected)
                setError(tooLarge ? "Choose a logo file of 1 MB or less." : "")
              }}
            />
          </div>
          {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
          <DialogFooter>
            {agency.logo_version && (
              <Button type="button" variant="outline" disabled={saving} onClick={() => save(null)}>
                Remove logo
              </Button>
            )}
            <Button type="submit" disabled={!file || saving}>
              {saving ? "Saving…" : "Upload logo"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
