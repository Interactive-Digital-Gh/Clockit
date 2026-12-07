"use client"

import { Suspense, useEffect, useId, useMemo, useState } from "react"
import { useSearchParams } from "next/navigation"
import { Loader2, MapPin, MoreHorizontal, Plus, Trash2, TriangleAlert, Wifi } from "lucide-react"
import { toast } from "sonner"

import { AgencyLogo } from "@/components/agency-logo"
import { EditAgencyLogoDialog } from "@/components/edit-agency-logo-dialog"
import { AGENCIES_CHANGED_EVENT } from "@/components/network-setup-banner"
import { RequireRole } from "@/components/require-role"
import { PageHeader } from "@/components/ui/page-header"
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
import { FilterChip, SectionCard, SectionHeader, TonePill } from "@/components/ui/section-card"
import { useAttendanceRange, useEmployees } from "@/hooks/use-attendance"
import { api, ApiError } from "@/lib/api"
import { activeRoster, dateKey, SHIFT_START_LABEL } from "@/lib/attendance-insights"
import { cn, pluralize } from "@/lib/utils"
import { ADMIN_ROLES, type Agency } from "@/lib/types"

const DEFAULT_RADIUS_M = 150
const RADIUS_PRESETS = [100, 150, 200, 500]
const LOW_ATTENDANCE = 0.85

function notifyAgenciesChanged() {
  window.dispatchEvent(new Event(AGENCIES_CHANGED_EVENT))
}

function toCsv(values: string[] | undefined): string {
  return (values ?? []).join(", ")
}

function fromCsv(value: string): string[] {
  return value
    .split(",")
    .map((v) => v.trim())
    .filter(Boolean)
}

function networkCount(agency: Agency): number {
  return (agency.network_config?.allowed_public_ips?.length ?? 0) + (agency.network_config?.allowed_subnets?.length ?? 0)
}

function hasLocation(agency: Agency): boolean {
  return agency.latitude != null && agency.longitude != null
}

const fieldLabel = "block text-[13px] leading-[18px] font-semibold tracking-[0.1px] text-ink"
const fieldHint = "text-[13px] leading-[18px] tracking-[0.1px] text-ink-tertiary"
const fieldInput =
  "h-12 w-full rounded-[14px] border border-line bg-canvas px-[15px] text-sm leading-5 text-ink outline-none transition-shadow placeholder:text-ink-tertiary focus-visible:border-brand focus-visible:shadow-[0_0_0_4px_rgba(33,75,146,0.15)]"

function DeleteAgencyDialog({ agency, onDeleted }: { agency: Agency; onDeleted: (id: string) => void }) {
  const [open, setOpen] = useState(false)
  const [deleting, setDeleting] = useState(false)

  const handleDelete = async () => {
    setDeleting(true)
    try {
      await api.deleteAgency(agency.id)
      toast.success(`Deleted ${agency.name}`)
      onDeleted(agency.id)
      notifyAgenciesChanged()
      setOpen(false)
    } catch (error) {
      // 409 = employees still assigned; the API message explains what to do.
      toast.error(error instanceof ApiError ? error.message : "Failed to delete agency")
    } finally {
      setDeleting(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger
        render={
          <Button
            variant="ghost"
            className="text-danger-text hover:bg-danger-bg hover:text-danger-text"
          />
        }
      >
        <Trash2 aria-hidden="true" />
        Delete agency
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <TriangleAlert className="h-5 w-5 text-alert" />
            Delete {agency.name}?
          </DialogTitle>
          <DialogDescription className="pt-2">
            This can&apos;t be undone. The agency and its check-in rules are removed permanently. Deleting is blocked
            while employees are still assigned to it.
          </DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button variant="outline" onClick={() => setOpen(false)} disabled={deleting}>
            Cancel
          </Button>
          <Button variant="destructive" onClick={handleDelete} disabled={deleting}>
            {deleting ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                Deleting…
              </>
            ) : (
              "Yes, delete it"
            )}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

function AddAgencyDialog({ onCreated }: { onCreated: (agency: Agency) => void }) {
  const [open, setOpen] = useState(false)
  const [name, setName] = useState("")
  const [code, setCode] = useState("")
  const [address, setAddress] = useState("")
  const [saving, setSaving] = useState(false)

  const handleCreate = async () => {
    if (!name.trim() || saving) return
    setSaving(true)
    try {
      const created = await api.createAgency({
        name: name.trim(),
        agency_code: code.trim() || undefined,
        address: address.trim() || undefined,
      })
      toast.success(`Created ${created.name}. Set its check-in area and WiFi next.`)
      onCreated(created)
      notifyAgenciesChanged()
      setOpen(false)
      setName("")
      setCode("")
      setAddress("")
    } catch (error) {
      toast.error(error instanceof ApiError ? error.message : "Failed to create agency")
    } finally {
      setSaving(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger render={<Button />}>
        <Plus aria-hidden="true" />
        Add agency
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Add agency</DialogTitle>
          <DialogDescription>
            A new office or team whose staff clock in with Clockit. You set its check-in area and WiFi after creating it.
          </DialogDescription>
        </DialogHeader>
        <div className="grid gap-4 py-2">
          <div className="grid gap-2">
            <Label htmlFor="agency-name">Name</Label>
            <Input id="agency-name" value={name} onChange={(e) => setName(e.target.value)} placeholder="Accra HQ" autoFocus />
          </div>
          <div className="grid gap-2">
            <Label htmlFor="agency-code">Code (optional)</Label>
            <Input id="agency-code" value={code} onChange={(e) => setCode(e.target.value)} placeholder="ACC-HQ" />
            <p className="text-xs text-ink-tertiary">A short identifier used in lists and exports.</p>
          </div>
          <div className="grid gap-2">
            <Label htmlFor="agency-address">Address (optional)</Label>
            <Input
              id="agency-address"
              value={address}
              onChange={(e) => setAddress(e.target.value)}
              placeholder="12 Independence Ave, Accra"
            />
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => setOpen(false)} disabled={saving}>
            Cancel
          </Button>
          <Button onClick={handleCreate} disabled={!name.trim() || saving}>
            {saving ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                Creating…
              </>
            ) : (
              "Create agency"
            )}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

interface AgencyStats {
  staff: number
  present: number
}

function AgencyCard({
  agency,
  stats,
  selected,
  onSelect,
}: {
  agency: Agency
  stats: AgencyStats
  selected: boolean
  onSelect: () => void
}) {
  const networks = networkCount(agency)
  const located = hasLocation(agency)
  const ready = networks > 0 || located
  const rate = stats.staff > 0 ? Math.min(1, stats.present / stats.staff) : null
  const low = rate != null && rate < LOW_ATTENDANCE

  return (
    <button
      type="button"
      aria-pressed={selected}
      onClick={onSelect}
      className={cn(
        "w-full rounded-[22px] p-[19px] text-left transition-colors outline-none focus-visible:ring-3 focus-visible:ring-ring/40",
        selected
          ? "border-[1.5px] border-brand bg-card p-[18.5px] shadow-[0_10px_28px_-10px_rgba(33,75,146,0.12)]"
          : "border border-line bg-canvas hover:border-line-strong",
      )}
    >
      <div className="flex items-start gap-4">
        <span className="flex size-12 shrink-0 items-center justify-center overflow-hidden rounded-2xl bg-brand-subtle">
          {agency.logo_version ? (
            <AgencyLogo key={`${agency.id}-${agency.logo_version}`} agencyId={agency.id} alt="" className="size-8 object-contain" />
          ) : (
            <MapPin className="size-[22px] text-brand" aria-hidden="true" />
          )}
        </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate font-heading text-lg leading-[26px] font-semibold text-ink">{agency.name}</span>
          <span className={`block truncate ${fieldHint}`}>{agency.address ?? "No address yet"}</span>
        </span>
        <TonePill tone={ready ? "success" : "warning"} className="mt-1.5">
          {ready ? "Check-in ready" : "Needs setup"}
        </TonePill>
      </div>

      <div className="grid grid-cols-3 gap-4 pt-5">
        <div>
          <p className="text-[13px] leading-[18px] tracking-[0.1px] text-ink-secondary">Staff</p>
          <p className="pt-0.5 font-heading text-xl leading-7 font-semibold tracking-[-0.2px] text-ink tabular-nums">{stats.staff}</p>
        </div>
        <div>
          <p className="text-[13px] leading-[18px] tracking-[0.1px] text-ink-secondary">Check-in area</p>
          <p className="pt-1 text-base leading-6 font-medium text-ink">
            {located ? `Within ${agency.geofence_radius_m ?? DEFAULT_RADIUS_M} m` : "Not set"}
          </p>
        </div>
        <div>
          <p className="text-[13px] leading-[18px] tracking-[0.1px] text-ink-secondary">In today</p>
          <p
            className={cn(
              "pt-0.5 font-heading text-xl leading-7 font-semibold tracking-[-0.2px] tabular-nums",
              low ? "text-warning-text" : "text-ink",
            )}
          >
            {rate == null ? "–" : `${Math.round(rate * 100)}%`}
          </p>
          <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-subtle">
            <div
              className={cn("h-full rounded-full", low ? "bg-warning-solid" : "bg-brand")}
              style={{ width: `${(rate ?? 0) * 100}%` }}
            />
          </div>
        </div>
      </div>

      <div className="flex items-center gap-2 pt-4">
        <span className="flex size-7 shrink-0 items-center justify-center rounded-full bg-brand-subtle">
          <Wifi className="size-3.5 text-brand" aria-hidden="true" />
        </span>
        <span className="truncate text-[13px] leading-[18px] tracking-[0.1px] text-ink-secondary">
          {networks > 0
            ? `${networks} office ${pluralize(networks, "network")} recognised`
            : "No office WiFi set, so clock-ins can only verify by location or QR"}
        </span>
      </div>
    </button>
  )
}

/** A schematic of the geofence, not a map: the ring grows with the chosen radius. */
function AreaPreview({ radius, located }: { radius: number; located: boolean }) {
  const ring = Math.round(60 + Math.min(1, Math.log(radius / 50) / Math.log(20)) * 90)
  return (
    <div
      aria-hidden="true"
      className="relative h-[180px] overflow-hidden rounded-[18px] border border-line bg-[#f0f2f7]"
      style={{
        backgroundImage:
          "linear-gradient(rgba(255,255,255,0.9) 2px, transparent 2px), linear-gradient(90deg, rgba(255,255,255,0.9) 2px, transparent 2px)",
        backgroundSize: "48px 48px",
        backgroundPosition: "center",
      }}
    >
      <span className="absolute top-3.5 left-3.5 rounded-full bg-card px-2.5 py-[5px] text-xs leading-4 font-semibold tracking-[0.2px] text-ink shadow-[0_2px_8px_-2px_rgba(33,75,146,0.12)]">
        {located ? `${radius} m check-in area` : "No location set yet"}
      </span>
      {located && (
        <span
          className="absolute top-1/2 left-1/2 flex -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border-[1.5px] border-dashed border-brand-300 bg-brand/10 transition-[width,height] duration-300"
          style={{ width: ring, height: ring }}
        >
          <span className="size-[18px] rounded-full border-[3px] border-white bg-brand shadow-[0_2px_6px_rgba(33,75,146,0.4)]" />
        </span>
      )}
    </div>
  )
}

function AgencyEditor({
  agency,
  focusNetwork,
  onSaved,
  onDeleted,
}: {
  agency: Agency
  focusNetwork: boolean
  onSaved: (updated: Agency) => void
  onDeleted: (id: string) => void
}) {
  const id = useId()
  const [name, setName] = useState(agency.name)
  const [code, setCode] = useState(agency.agency_code ?? "")
  const [address, setAddress] = useState(agency.address ?? "")
  const [latitude, setLatitude] = useState(agency.latitude?.toString() ?? "")
  const [longitude, setLongitude] = useState(agency.longitude?.toString() ?? "")
  const [radius, setRadius] = useState(agency.geofence_radius_m ?? DEFAULT_RADIUS_M)
  const [publicIps, setPublicIps] = useState(toCsv(agency.network_config?.allowed_public_ips))
  const [subnets, setSubnets] = useState(toCsv(agency.network_config?.allowed_subnets))
  const [confirming, setConfirming] = useState(false)
  const [saving, setSaving] = useState(false)
  const [locating, setLocating] = useState(false)

  const reset = () => {
    setName(agency.name)
    setCode(agency.agency_code ?? "")
    setAddress(agency.address ?? "")
    setLatitude(agency.latitude?.toString() ?? "")
    setLongitude(agency.longitude?.toString() ?? "")
    setRadius(agency.geofence_radius_m ?? DEFAULT_RADIUS_M)
    setPublicIps(toCsv(agency.network_config?.allowed_public_ips))
    setSubnets(toCsv(agency.network_config?.allowed_subnets))
    setConfirming(false)
  }

  const lat = latitude.trim()
  const lng = longitude.trim()
  const bothOrNeither = (lat === "") === (lng === "")
  const coordsValid = [lat, lng].every((v) => v === "" || !Number.isNaN(Number(v)))
  const located = lat !== "" && lng !== "" && coordsValid
  const radiusOptions = RADIUS_PRESETS.includes(radius) ? RADIUS_PRESETS : [...RADIUS_PRESETS, radius].sort((a, b) => a - b)

  const dirty =
    name.trim() !== agency.name ||
    code.trim() !== (agency.agency_code ?? "") ||
    address.trim() !== (agency.address ?? "") ||
    lat !== (agency.latitude?.toString() ?? "") ||
    lng !== (agency.longitude?.toString() ?? "") ||
    radius !== (agency.geofence_radius_m ?? DEFAULT_RADIUS_M) ||
    toCsv(fromCsv(publicIps)) !== toCsv(agency.network_config?.allowed_public_ips) ||
    toCsv(fromCsv(subnets)) !== toCsv(agency.network_config?.allowed_subnets)
  const canSave = dirty && name.trim().length > 0 && bothOrNeither && coordsValid && !saving

  const useCurrentLocation = () => {
    if (!navigator.geolocation) {
      toast.error("This browser doesn't support location")
      return
    }
    setLocating(true)
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setLatitude(pos.coords.latitude.toFixed(6))
        setLongitude(pos.coords.longitude.toFixed(6))
        setConfirming(false)
        setLocating(false)
      },
      () => {
        toast.error("Couldn't get your location. Check the browser's location permission.")
        setLocating(false)
      },
      { enableHighAccuracy: true, timeout: 10000 },
    )
  }

  const handleSave = async () => {
    if (!canSave) return
    if (!confirming) {
      setConfirming(true)
      return
    }
    setSaving(true)
    try {
      const updated = await api.saveAgency(agency.id, {
        name: name.trim(),
        agency_code: code.trim() || null,
        address: address.trim() || null,
        network_config: {
          description: agency.network_config?.description,
          allowed_public_ips: fromCsv(publicIps),
          allowed_subnets: fromCsv(subnets),
        },
        latitude: lat ? Number(lat) : null,
        longitude: lng ? Number(lng) : null,
        geofence_radius_m: located ? radius : null,
      })
      toast.success(`Saved ${updated.name}`)
      onSaved(updated)
      notifyAgenciesChanged()
    } catch (error) {
      toast.error(error instanceof ApiError ? error.message : "Failed to save agency")
    } finally {
      setSaving(false)
      setConfirming(false)
    }
  }

  const edit = <T,>(setter: (value: T) => void) => (value: T) => {
    setter(value)
    setConfirming(false)
  }

  return (
    <SectionCard className="p-6">
      <div className="flex items-center gap-3">
        <div className="flex size-11 shrink-0 items-center justify-center rounded-[14px] border border-line bg-canvas">
          <MoreHorizontal className="size-[22px] text-[var(--hr-icon-primary)]" aria-hidden="true" />
        </div>
        <div className="min-w-0">
          <h2 className="truncate text-xl leading-7 font-semibold tracking-[-0.2px] text-ink">{agency.name}</h2>
          <p className={fieldHint}>Edit agency details</p>
        </div>
      </div>

      <div className="grid gap-4 pt-7 sm:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <div>
          <label htmlFor={`${id}-name`} className={fieldLabel}>
            Name
          </label>
          <input id={`${id}-name`} value={name} onChange={(e) => edit(setName)(e.target.value)} className={`${fieldInput} mt-2`} />
        </div>
        <div>
          <label htmlFor={`${id}-code`} className={fieldLabel}>
            Code
          </label>
          <input
            id={`${id}-code`}
            value={code}
            onChange={(e) => edit(setCode)(e.target.value)}
            placeholder="ACC-HQ"
            className={`${fieldInput} mt-2`}
          />
        </div>
      </div>

      <label htmlFor={`${id}-address`} className={`${fieldLabel} pt-4`}>
        Address
      </label>
      <input
        id={`${id}-address`}
        value={address}
        onChange={(e) => edit(setAddress)(e.target.value)}
        placeholder="12 Independence Ave, Accra"
        className={`${fieldInput} mt-2`}
      />

      <div className="pt-3">
        <AreaPreview radius={radius} located={located} />
      </div>

      <p className={`${fieldLabel} pt-5`}>Check-in area</p>
      <div className="flex flex-wrap gap-2 pt-2.5">
        {radiusOptions.map((option) => (
          <FilterChip key={option} active={radius === option} onClick={() => edit(setRadius)(option)}>
            {option} m
          </FilterChip>
        ))}
      </div>
      <p className={`${fieldHint} pt-3`}>
        How close to the office a clock-in must be to count as on-site. 150 m allows for normal GPS drift.
      </p>

      <div className="grid gap-4 pt-5 sm:grid-cols-2">
        <div>
          <label htmlFor={`${id}-lat`} className={fieldLabel}>
            Latitude
          </label>
          <input
            id={`${id}-lat`}
            value={latitude}
            onChange={(e) => edit(setLatitude)(e.target.value)}
            placeholder="5.603700"
            inputMode="decimal"
            className={`${fieldInput} mt-2`}
          />
        </div>
        <div>
          <label htmlFor={`${id}-lng`} className={fieldLabel}>
            Longitude
          </label>
          <input
            id={`${id}-lng`}
            value={longitude}
            onChange={(e) => edit(setLongitude)(e.target.value)}
            placeholder="-0.186900"
            inputMode="decimal"
            className={`${fieldInput} mt-2`}
          />
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-3 pt-3">
        <Button variant="outline" onClick={useCurrentLocation} disabled={locating}>
          {locating ? <Loader2 className="animate-spin" aria-hidden="true" /> : <MapPin aria-hidden="true" />}
          Use my current location
        </Button>
        {(!bothOrNeither || !coordsValid) && (
          <p className="text-[13px] leading-[18px] text-danger-text">Enter both latitude and longitude as numbers.</p>
        )}
      </div>

      <div className="mt-6 border-t border-line pt-5">
        <label htmlFor={`${id}-ips`} className={fieldLabel}>
          Office WiFi
        </label>
        <input
          id={`${id}-ips`}
          value={publicIps}
          onChange={(e) => edit(setPublicIps)(e.target.value)}
          placeholder="203.0.113.7"
          autoFocus={focusNetwork}
          className={`${fieldInput} mt-2`}
        />
        <p className={`${fieldHint} pt-2`}>
          The office&apos;s public IP address, the strongest sign someone is really on site. Separate several with
          commas. Find it by searching &quot;what&apos;s my IP&quot; while on the office WiFi.
        </p>

        <label htmlFor={`${id}-subnets`} className={`${fieldLabel} pt-4`}>
          Device addresses on the office network
        </label>
        <input
          id={`${id}-subnets`}
          value={subnets}
          onChange={(e) => edit(setSubnets)(e.target.value)}
          placeholder="192.168.1., 192.168.2."
          className={`${fieldInput} mt-2`}
        />
        <p className={`${fieldHint} pt-2`}>
          The start of each address, ending in a dot, one per network. Separate several with commas.
        </p>
      </div>

      <div className="mt-6 flex flex-wrap items-center gap-2 border-t border-line pt-5">
        <EditAgencyLogoDialog agency={agency} onSaved={onSaved} />
        <DeleteAgencyDialog agency={agency} onDeleted={onDeleted} />
      </div>

      {confirming && (
        <p className="mt-5 flex items-center gap-2 rounded-2xl bg-warning-bg px-4 py-3 text-sm leading-5 text-warning-text">
          <TriangleAlert className="size-4 shrink-0" aria-hidden="true" />
          Sure? These details decide whether clock-ins here count as on-site.
        </p>
      )}

      <div className="flex flex-wrap justify-end gap-3 pt-6">
        <Button variant="outline" className="h-12 px-[18px]" onClick={reset} disabled={!dirty || saving}>
          Cancel
        </Button>
        <Button className="h-12 px-[18px]" onClick={handleSave} disabled={!canSave}>
          {saving ? (
            <>
              <Loader2 className="animate-spin" aria-hidden="true" />
              Saving…
            </>
          ) : confirming ? (
            "Yes, save changes"
          ) : (
            "Save changes"
          )}
        </Button>
      </div>
    </SectionCard>
  )
}

function AgenciesPageContent() {
  const [agencies, setAgencies] = useState<Agency[]>([])
  const [isLoading, setIsLoading] = useState(true)
  // ?configure=<agencyId> (from the network-setup banner) opens that agency with its WiFi field focused.
  const configureId = useSearchParams().get("configure")
  const [selectedId, setSelectedId] = useState<string | null>(configureId)

  const [today] = useState(() => dateKey(new Date()))
  const { employees } = useEmployees()
  const { records } = useAttendanceRange(today, today, 60_000)

  useEffect(() => {
    let cancelled = false
    api
      .agencies()
      .then((data) => {
        if (!cancelled) setAgencies(data)
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setIsLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [])

  const stats = useMemo(() => {
    const byAgency = new Map<string, AgencyStats>()
    const agencyOf = new Map<string, string>()
    for (const employee of activeRoster(employees)) {
      if (!employee.agency_id) continue
      agencyOf.set(employee.id, employee.agency_id)
      const entry = byAgency.get(employee.agency_id) ?? { staff: 0, present: 0 }
      entry.staff += 1
      byAgency.set(employee.agency_id, entry)
    }
    for (const employeeId of new Set(records.map((record) => record.employee_id))) {
      const entry = byAgency.get(agencyOf.get(employeeId) ?? "")
      if (entry) entry.present += 1
    }
    return byAgency
  }, [employees, records])

  const selected = agencies.find((agency) => agency.id === selectedId) ?? agencies[0] ?? null

  const handleSaved = (updated: Agency) => {
    setAgencies((prev) => prev.map((agency) => (agency.id === updated.id ? updated : agency)))
  }

  return (
    <div className="flex flex-col gap-4">
      <PageHeader
        title="Agencies"
        description={
          isLoading
            ? "Offices using Clockit"
            : `${agencies.length} ${pluralize(agencies.length, "office")} using Clockit. Shifts start at ${SHIFT_START_LABEL} everywhere.`
        }
        className="pb-1"
      />

      <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <SectionCard className="p-6">
          <SectionHeader icon={MapPin} title="All agencies">
            <AddAgencyDialog
              onCreated={(created) => {
                setAgencies((prev) => [...prev, created])
                setSelectedId(created.id)
              }}
            />
          </SectionHeader>

          <div className="flex flex-col gap-4 pt-7">
            {agencies.map((agency) => (
              <AgencyCard
                key={agency.id}
                agency={agency}
                stats={stats.get(agency.id) ?? { staff: 0, present: 0 }}
                selected={agency.id === selected?.id}
                onSelect={() => setSelectedId(agency.id)}
              />
            ))}
            {agencies.length === 0 && (
              <p className="py-12 text-center text-sm text-ink-tertiary">
                {isLoading ? "Loading…" : "No agencies yet. Add the first one to get started."}
              </p>
            )}
          </div>
        </SectionCard>

        {selected && (
          <AgencyEditor
            // Remount on selection or after a save so the form always starts from the stored values.
            key={`${selected.id}:${JSON.stringify(selected)}`}
            agency={selected}
            focusNetwork={selected.id === configureId}
            onSaved={handleSaved}
            onDeleted={(id) => {
              setAgencies((prev) => prev.filter((agency) => agency.id !== id))
              setSelectedId(null)
            }}
          />
        )}
      </div>
    </div>
  )
}

export default function AgenciesPage() {
  return (
    <RequireRole allowed={ADMIN_ROLES}>
      {/* Suspense: useSearchParams needs it during static prerender */}
      <Suspense>
        <AgenciesPageContent />
      </Suspense>
    </RequireRole>
  )
}
