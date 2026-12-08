"use client"

import { useEffect, useMemo, useState, useSyncExternalStore } from "react"
import { ArrowUpRight, ChevronDown, Download, MoreHorizontal, QrCode, TriangleAlert } from "lucide-react"
import { toast } from "sonner"

import { PageHeader } from "@/components/ui/page-header"
import { Button } from "@/components/ui/button"
import { Skeleton } from "@/components/ui/skeleton"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog"
import { FilterChip, SectionCard, SectionHeader, TonePill } from "@/components/ui/section-card"
import { RequireRole } from "@/components/require-role"
import { StyledQrCode, downloadQrCode } from "@/components/qr-code-display"
import { useAttendanceRange } from "@/hooks/use-attendance"
import { api, ApiError } from "@/lib/api"
import { clockOf, dateKey, sessionsOf } from "@/lib/attendance-insights"
import { watchQr } from "@/lib/qr-refresh"
import { pluralize } from "@/lib/utils"
import { ADMIN_ROLES, type AttendanceQrToken, type AttendanceRecord } from "@/lib/types"

const KIOSK_PATH = "/kiosk/qr-code"
const REFRESH_PRESETS = [30, 60, 300]
const UNIT_SECONDS = { Seconds: 1, Minutes: 60, Hours: 3600 }
type IntervalUnit = keyof typeof UNIT_SECONDS
const MAX_INTERVAL_SECONDS = 86400

export default function QrCodePage() {
  return (
    <RequireRole allowed={ADMIN_ROLES}>
      <QrCodePageContent />
    </RequireRole>
  )
}

function intervalLabel(seconds: number, short = false): string {
  if (seconds < 120 || seconds % 60 !== 0) return short ? `${seconds} sec` : `${seconds} ${pluralize(seconds, "second")}`
  const minutes = seconds / 60
  if (minutes < 120 || minutes % 60 !== 0) return short ? `${minutes} min` : `${minutes} ${pluralize(minutes, "minute")}`
  const hours = minutes / 60
  return short ? `${hours} hr` : `${hours} ${pluralize(hours, "hour")}`
}

/** Clock-in times of today's QR scans, across every session of every record. */
function qrScanTimes(records: AttendanceRecord[]): string[] {
  const times: string[] = []
  for (const record of records) {
    if (record.sessions?.length) {
      for (const session of record.sessions) {
        if (session.verification_source === "office_qr") times.push(session.clock_in_time)
      }
    } else if (record.verification_source === "office_qr") {
      for (const session of sessionsOf(record)) times.push(session.clock_in_time)
    }
  }
  return times.sort()
}

const subscribeNever = () => () => {}

const fieldLabel = "text-[13px] leading-[18px] font-semibold tracking-[0.1px] text-ink"
const fieldHint = "text-[13px] leading-[18px] tracking-[0.1px] text-ink-tertiary"

function StatTile({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-[20px] border border-line bg-canvas p-5">
      <p className="text-sm leading-5 text-ink-secondary">{label}</p>
      <p className="pt-3 text-[40px] leading-none font-light tracking-[-1.2px] text-ink tabular-nums">{value}</p>
    </div>
  )
}

function CustomIntervalForm({ current, saving, onSave, onCancel }: {
  current: number | null
  saving: boolean
  onSave: (seconds: number) => void
  onCancel: () => void
}) {
  const initialUnit = current && current % 3600 === 0 ? "Hours" : current && current % 60 === 0 ? "Minutes" : "Seconds"
  const [unit, setUnit] = useState<IntervalUnit>(initialUnit)
  const [amount, setAmount] = useState(current ? String(current / UNIT_SECONDS[initialUnit]) : "")
  const max = MAX_INTERVAL_SECONDS / UNIT_SECONDS[unit]
  const valid = /^\d+$/.test(amount) && Number(amount) >= 1 && Number(amount) <= max

  return (
    <form id="custom-qr-interval" aria-label="Custom refresh interval" className="mt-4 rounded-2xl border border-line bg-canvas p-4"
      onSubmit={(event) => {
        event.preventDefault()
        if (valid && !saving) onSave(Number(amount) * UNIT_SECONDS[unit])
      }}>
      <fieldset disabled={saving} className="grid grid-cols-2 gap-x-3 gap-y-2">
        <label className={fieldLabel}>Duration
          <input type="number" inputMode="numeric" min={1} max={max} step={1} required value={amount}
            aria-describedby="qr-duration-hint" aria-invalid={amount !== "" && !valid} onChange={(event) => setAmount(event.target.value)}
            className="mt-1.5 h-10 w-full rounded-xl border border-line-strong bg-card px-3 text-sm font-normal outline-none focus-visible:ring-2 focus-visible:ring-brand/50" />
        </label>
        <label className={fieldLabel}>Unit
          <span className="relative mt-1.5 block">
            <select value={unit} onChange={(event) => setUnit(event.target.value as IntervalUnit)}
              className="h-10 w-full appearance-none rounded-xl border border-line-strong bg-card pr-8 pl-3 text-sm font-normal outline-none focus-visible:ring-2 focus-visible:ring-brand/50 forced-colors:appearance-auto">
              {Object.keys(UNIT_SECONDS).map((item) => <option key={item}>{item}</option>)}
            </select>
            <ChevronDown aria-hidden="true" className="pointer-events-none absolute top-1/2 right-3 size-4 -translate-y-1/2 text-ink-tertiary forced-colors:hidden" />
          </span>
        </label>
        <p id="qr-duration-hint" className={`col-span-2 text-xs ${amount && !valid ? "text-danger-text" : "text-ink-secondary"}`}>
          Enter a whole number from 1 to {max.toLocaleString("en-US")}.
        </p>
      </fieldset>
      <div className="mt-4 flex flex-wrap justify-end gap-2">
        <Button type="button" variant="outline" disabled={saving} onClick={onCancel}>Cancel</Button>
        <Button type="submit" disabled={!valid || saving}>{saving ? "Saving…" : "Save interval"}</Button>
      </div>
    </form>
  )
}

function QrCodePageContent() {
  const [live, setLive] = useState<{ qr: AttendanceQrToken; at: number } | null>(null)
  const [isLoading, setIsLoading] = useState(true)
  const [refreshKey, setRefreshKey] = useState(0)
  const [tick, setTick] = useState(() => Date.now())
  const [isRotating, setIsRotating] = useState(false)
  const [confirmOpen, setConfirmOpen] = useState(false)
  const [rotationSeconds, setRotationSeconds] = useState<number | null>(null)
  const [loadingInterval, setLoadingInterval] = useState(true)
  const [savingInterval, setSavingInterval] = useState(false)
  const [editingCustom, setEditingCustom] = useState(false)

  const [today] = useState(() => dateKey(new Date()))
  const { records } = useAttendanceRange(today, today, 60_000)
  const scans = useMemo(() => qrScanTimes(records), [records])

  const origin = useSyncExternalStore(subscribeNever, () => window.location.origin, () => "")
  const displayUrl = `${origin}${KIOSK_PATH}`

  useEffect(() => {
    let cancelled = false
    api
      .qrSettings()
      .then((settings) => {
        if (!cancelled) setRotationSeconds(settings.rotation_seconds)
      })
      .catch(() => {})
      .finally(() => { if (!cancelled) setLoadingInterval(false) })
    return () => {
      cancelled = true
    }
  }, [])

  useEffect(
    () =>
      watchQr(
        api.attendanceQr,
        (current) => {
          setLive({ qr: current, at: Date.now() })
          setTick(Date.now())
          setIsLoading(false)
        },
        () => setIsLoading(false),
      ),
    [refreshKey],
  )

  useEffect(() => {
    const id = setInterval(() => setTick(Date.now()), 1000)
    return () => clearInterval(id)
  }, [])

  const qr = live?.qr ?? null
  const expires = qr?.expires_in_seconds
  const remaining =
    live && typeof expires === "number" ? Math.max(0, Math.ceil(expires - (tick - live.at) / 1000)) : null
  const isAuto = remaining != null
  const progress = remaining != null && rotationSeconds ? Math.min(1, remaining / rotationSeconds) : 0

  const savedCustom = rotationSeconds !== null && !REFRESH_PRESETS.includes(rotationSeconds)
  const handleInterval = async (seconds: number) => {
    if (loadingInterval || savingInterval) return
    if (seconds === rotationSeconds) {
      setEditingCustom(false)
      return
    }
    setSavingInterval(true)
    try {
      const saved = await api.updateQrSettings(seconds)
      setRotationSeconds(saved.rotation_seconds)
      setEditingCustom(false)
      setRefreshKey((key) => key + 1)
      toast.success(`The code now refreshes every ${intervalLabel(saved.rotation_seconds)}`)
    } catch (error: unknown) {
      toast.error(error instanceof ApiError ? error.message : "Could not save the refresh setting")
    } finally {
      setSavingInterval(false)
    }
  }

  const handleRotate = async () => {
    setIsRotating(true)
    try {
      const next = await api.rotateAttendanceQr()
      setLive({ qr: next, at: Date.now() })
      setConfirmOpen(false)
      setRefreshKey((key) => key + 1)
      toast.success("New code is live")
    } catch (error: unknown) {
      toast.error(error instanceof ApiError ? error.message : "Could not reset the code")
    } finally {
      setIsRotating(false)
    }
  }

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(displayUrl)
      toast.success("Display link copied")
    } catch {
      toast.error("Could not copy. Select the link and copy it by hand.")
    }
  }

  const downloadButton = (
    <Button variant="outline" onClick={() => qr && downloadQrCode(qr.token)} disabled={!qr}>
      <Download aria-hidden="true" />
      Download PNG
    </Button>
  )

  return (
    <div className="flex flex-col gap-4">
      <PageHeader
        title="QR codes"
        description="The live code staff scan to clock in, so a scan also confirms they are in the office."
        className="pb-1"
      />

      <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <SectionCard className="p-6">
          <SectionHeader icon={QrCode} title="Live code">
            {qr && <TonePill tone="success">Live</TonePill>}
          </SectionHeader>

          <div className="mx-auto mt-10 flex size-[340px] max-w-full items-center justify-center rounded-[36px] border border-line bg-card shadow-[0_16px_40px_-12px_rgba(33,75,146,0.1)]">
            {isLoading || !qr ? (
              <Skeleton className="size-[280px] rounded-2xl" />
            ) : (
              <StyledQrCode value={qr.token} size={280} />
            )}
          </div>

          <div className="mx-auto flex w-[340px] max-w-full flex-col items-center pt-5">
            <p className="text-sm leading-5 text-ink-secondary">One code for every agency</p>
            {isAuto ? (
              <>
                <div
                  className="mt-5 h-1.5 w-full overflow-hidden rounded-full bg-subtle"
                  role="progressbar"
                  aria-label="Time until the next code"
                  aria-valuemin={0}
                  aria-valuemax={rotationSeconds ?? undefined}
                  aria-valuenow={remaining ?? undefined}
                >
                  <div
                    className="h-full rounded-full bg-brand transition-[width] duration-1000 ease-linear"
                    style={{ width: `${progress * 100}%` }}
                  />
                </div>
                <p className="pt-3 text-sm leading-5 font-medium text-ink tabular-nums">
                  New code in {intervalLabel(remaining ?? 0)}
                </p>
              </>
            ) : null}
          </div>

          <div className="grid gap-4 pt-10 sm:grid-cols-3">
            <StatTile label="Scans today" value={String(scans.length)} />
            <StatTile label="Last scan" value={scans.length ? clockOf(scans[scans.length - 1]) : "None"} />
            <StatTile
              label="Refreshes every"
              value={rotationSeconds == null ? (loadingInterval ? "…" : "—") : intervalLabel(rotationSeconds, true)}
            />
          </div>

          <div className="flex flex-wrap justify-center gap-3 pt-10 pb-4">
            <Button
              className="h-12 px-[18px]"
              nativeButton={false}
              render={<a href={KIOSK_PATH} target="_blank" rel="noreferrer" />}
            >
              <ArrowUpRight aria-hidden="true" />
              Open display
            </Button>
            <Button variant="outline" className="h-12 px-[18px]" onClick={() => qr && downloadQrCode(qr.token)} disabled={!qr}>
              <Download aria-hidden="true" />
              Download code
            </Button>
          </div>
        </SectionCard>

        <SectionCard className="p-6">
          <SectionHeader icon={MoreHorizontal} title="Code settings" />

          <p className={`${fieldLabel} pt-8`}>Refresh every</p>
          <div className="flex flex-wrap gap-2 pt-2.5">
            {REFRESH_PRESETS.map((seconds) => (
              <FilterChip
                key={seconds}
                active={!editingCustom && rotationSeconds === seconds}
                disabled={loadingInterval || savingInterval}
                onClick={() => handleInterval(seconds)}
              >
                {intervalLabel(seconds)}
              </FilterChip>
            ))}
            <FilterChip active={editingCustom || savedCustom} aria-expanded={editingCustom}
              aria-controls={editingCustom ? "custom-qr-interval" : undefined}
              disabled={loadingInterval || savingInterval} onClick={() => setEditingCustom(!editingCustom)}>
              Custom{savedCustom && rotationSeconds !== null && ` · ${intervalLabel(rotationSeconds, true)}`}
            </FilterChip>
          </div>
          {editingCustom && <CustomIntervalForm current={rotationSeconds} saving={savingInterval}
            onSave={handleInterval} onCancel={() => setEditingCustom(false)} />}
          <p className={`${fieldHint} pt-3`}>The same refresh interval applies to every reception display.</p>

          <div className="mt-6 border-t border-line pt-5">
            <p className={fieldLabel}>Display link</p>
            <div className="mt-2.5 flex h-[52px] items-center gap-3 rounded-2xl border border-line bg-canvas pr-2 pl-4">
              <p className="min-w-0 flex-1 truncate text-sm leading-5 text-ink">{displayUrl.replace(/^https?:\/\//, "")}</p>
              <Button variant="outline" onClick={handleCopy}>
                Copy
              </Button>
            </div>
            <p className={`${fieldHint} pt-3`}>
              Open this on the reception screen to show the live code. It needs no sign-in and keeps itself up to date.
            </p>
          </div>

          <div className="mt-6 border-t border-line pt-5">
            <p className={fieldLabel}>Printed copy</p>
            <p className={`${fieldHint} pt-1.5`}>
              Printed and downloaded codes expire at the next refresh.
            </p>
            <div className="pt-4">{downloadButton}</div>
          </div>

          <div className="mt-6 border-t border-line pt-5">
            <p className={`${fieldLabel} text-danger-text!`}>Reset code</p>
            <p className={`${fieldHint} pt-1.5`}>
              Makes a brand new code. Printed copies stop working straight away.
            </p>
            <div className="pt-4">
              <Dialog open={confirmOpen} onOpenChange={setConfirmOpen}>
                <DialogTrigger
                  render={
                    <button
                      type="button"
                      disabled={!qr}
                      className="inline-flex h-10 items-center rounded-full bg-danger-bg px-[18px] text-[13px] leading-[18px] font-semibold tracking-[0.1px] text-danger-text transition-colors outline-none hover:bg-danger-bg/70 focus-visible:ring-3 focus-visible:ring-ring/40 disabled:pointer-events-none disabled:opacity-50"
                    />
                  }
                >
                  Reset code
                </DialogTrigger>
                <DialogContent>
                  <DialogHeader>
                    <DialogTitle className="flex items-center gap-2">
                      <TriangleAlert className="h-5 w-5 text-alert" />
                      Reset the code now?
                    </DialogTitle>
                    <DialogDescription className="pt-2">
                      This can&apos;t be undone. The current code stops working immediately, so any printed copy needs
                      replacing. The reception display and staff phones pick up the new code on their own.
                    </DialogDescription>
                  </DialogHeader>
                  <DialogFooter>
                    <Button variant="outline" onClick={() => setConfirmOpen(false)} disabled={isRotating}>
                      Cancel
                    </Button>
                    <Button variant="destructive" onClick={handleRotate} disabled={isRotating}>
                      {isRotating ? "Resetting…" : "Yes, reset it"}
                    </Button>
                  </DialogFooter>
                </DialogContent>
              </Dialog>
            </div>
          </div>
        </SectionCard>
      </div>
    </div>
  )
}
