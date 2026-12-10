"use client"

import { useEffect, useId, useState } from "react"
import { UsersRound } from "lucide-react"
import { toast } from "sonner"

import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { api } from "@/lib/api"
import type { TrafficDelegation } from "@/lib/types"
import { formatDate } from "@/lib/utils"

export function TrafficHandover() {
  const fieldId = useId()
  const today = new Date().toISOString().slice(0, 10)
  const [open, setOpen] = useState(false)
  const [email, setEmail] = useState("")
  const [start, setStart] = useState(today)
  const [end, setEnd] = useState(today)
  const [handovers, setHandovers] = useState<TrafficDelegation[] | null>(null)
  const [loading, setLoading] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")

  useEffect(() => {
    if (!open) return
    let current = true
    api.trafficDelegations()
      .then((rows) => { if (current) setHandovers(rows) })
      .catch((err: Error) => { if (current) setError(err.message) })
      .finally(() => { if (current) setLoading(false) })
    return () => { current = false }
  }, [open])

  async function save(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setError("")
    setBusy(true)
    try {
      const handover = await api.delegateTraffic({ staff_email: email.trim(), start_date: start, end_date: end })
      setHandovers((current) => [...(current ?? []), handover].sort((a, b) => a.start_date.localeCompare(b.start_date)))
      setEmail("")
      toast.success("Planning handover scheduled")
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not schedule the handover.")
    } finally {
      setBusy(false)
    }
  }

  async function cancel(id: string) {
    setError("")
    setBusy(true)
    try {
      await api.revokeTrafficDelegation(id)
      setHandovers((current) => current?.filter((item) => item.id !== id) ?? [])
      toast.success("Planning handover cancelled")
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not cancel the handover.")
    } finally {
      setBusy(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={(next) => {
      if (busy) return
      setOpen(next)
      if (next) {
        setError("")
        setHandovers(null)
        setLoading(true)
      }
    }}>
      <DialogTrigger render={<Button variant="outline" />}>
        <UsersRound />Delegate duties
      </DialogTrigger>
      <DialogContent className="max-h-[90svh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Delegate work planning</DialogTitle>
          <DialogDescription>Give an Interactive Digital staff member access to work planning for the dates you choose.</DialogDescription>
        </DialogHeader>
        <form className="space-y-4" onSubmit={save}>
          <fieldset disabled={busy} className="grid gap-4">
            <div className="grid gap-2">
              <Label htmlFor={`${fieldId}-email`}>Staff Clockit email</Label>
              <Input id={`${fieldId}-email`} type="email" required value={email} onChange={(event) => setEmail(event.target.value)} />
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="grid gap-2">
                <Label htmlFor={`${fieldId}-start`}>From</Label>
                <Input id={`${fieldId}-start`} type="date" min={today} required value={start} onChange={(event) => {
                  const day = event.target.value
                  setStart(day)
                  if (end < day) setEnd(day)
                }} />
              </div>
              <div className="grid gap-2">
                <Label htmlFor={`${fieldId}-end`}>Through</Label>
                <Input id={`${fieldId}-end`} type="date" min={start || today} required value={end} onChange={(event) => setEnd(event.target.value)} />
              </div>
            </div>
          </fieldset>
          {!!handovers?.length && (
            <div className="space-y-2">
              <h3 className="font-medium">Scheduled handovers</h3>
              <ul className="divide-y rounded-lg border px-3">
                {handovers.map((handover) => (
                  <li key={handover.id} className="flex items-center justify-between gap-3 py-2">
                    <div className="min-w-0">
                      <p className="truncate font-medium">{handover.staff_name || handover.staff_email}</p>
                      <p className="text-xs text-muted-foreground">{formatDate(handover.start_date)} – {formatDate(handover.end_date)}</p>
                    </div>
                    <Button type="button" variant="ghost" size="sm" disabled={busy} onClick={() => cancel(handover.id)}>
                      Cancel handover
                    </Button>
                  </li>
                ))}
              </ul>
            </div>
          )}
          {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
          <DialogFooter>
            <Button type="submit" disabled={loading || busy || !email.trim() || !start || !end || end < start}>
              Schedule handover
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
