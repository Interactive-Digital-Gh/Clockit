"use client"

import { useId, useState, type FormEvent, type ReactNode } from "react"
import { KeyRound, Loader2 } from "lucide-react"
import { toast } from "sonner"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog"
import { ApiError } from "@/lib/api"

type Props = {
  email: string
  description: ReactNode
  onSave: (password: string) => Promise<unknown>
  label?: string
  maxLength?: number
}

export function SetPasswordButton({ email, description, onSave, label, maxLength }: Props) {
  const inputId = useId()
  const [open, setOpen] = useState(false)
  const [password, setPassword] = useState("")
  const [isSaving, setIsSaving] = useState(false)

  const changeOpen = (nextOpen: boolean) => {
    if (isSaving) return
    if (!nextOpen) setPassword("")
    setOpen(nextOpen)
  }

  const handleSave = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (isSaving || password.length < 8) return
    setIsSaving(true)
    try {
      await onSave(password)
      toast.success(`Password set for ${email}`)
      setPassword("")
      setOpen(false)
    } catch (error) {
      toast.error(error instanceof ApiError ? error.message : "Failed to set password")
    } finally {
      setIsSaving(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={changeOpen}>
      <DialogTrigger render={
        <Button variant="ghost" size={label ? "sm" : "icon-sm"} aria-label={`Set password for ${email}`} />
      }>
        <KeyRound className="h-4 w-4" />
        {label}
      </DialogTrigger>
      <DialogContent>
        <form onSubmit={handleSave}>
          <DialogHeader>
            <DialogTitle>Set password</DialogTitle>
            <DialogDescription>{description}</DialogDescription>
          </DialogHeader>
          <div className="grid gap-2 py-2">
            <Label htmlFor={inputId}>New password</Label>
            <Input
              id={inputId}
              type="password"
              minLength={8}
              maxLength={maxLength}
              autoComplete="new-password"
              required
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              disabled={isSaving}
              autoFocus
            />
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => changeOpen(false)} disabled={isSaving}>
              Cancel
            </Button>
            <Button type="submit" disabled={isSaving || password.length < 8}>
              {isSaving ? <Loader2 className="h-4 w-4 animate-spin" aria-label="Saving password" /> : "Save password"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
