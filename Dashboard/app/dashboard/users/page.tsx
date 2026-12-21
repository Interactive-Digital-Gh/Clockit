"use client"

import { useEffect, useMemo, useState } from "react"
import { Check, MoreHorizontal, ShieldCheck, UsersRound } from "lucide-react"
import { toast } from "sonner"

import { PageHeader } from "@/components/ui/page-header"
import { SearchInput } from "@/components/ui/search-input"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import {
  FilterChip,
  InitialsAvatar,
  Pager,
  PersonCell,
  SectionCard,
  SectionHeader,
  TonePill,
  type Tone,
} from "@/components/ui/section-card"
import { RequireRole } from "@/components/require-role"
import { SetPasswordButton } from "@/components/set-password-button"
import { api, ApiError } from "@/lib/api"
import { formatDate } from "@/lib/utils"
import { USER_MANAGER_ROLES, type Profile, type Role } from "@/lib/types"

const PAGE_SIZE = 9

const ROLE_LABELS: Record<Role, string> = {
  super_admin: "Superadmin",
  it: "IT",
  hr: "HR",
  front_desk: "Front desk",
  employee: "Staff",
}

const ROLE_TONES: Record<Role, Tone> = {
  super_admin: "neutral",
  it: "neutral",
  hr: "success",
  front_desk: "info",
  employee: "neutral",
}

const ROLE_SCOPE: Record<Role, string> = {
  super_admin: "Everything",
  it: "Everything",
  hr: "All agencies",
  front_desk: "Attendance and reports",
  employee: "Own attendance",
}

const ALL_ROLES = Object.keys(ROLE_LABELS) as Role[]

type Filter = "admins" | "front_desk" | "hr" | "it" | "employee"

const FILTERS: { key: Filter; label: string; match: (role: Role) => boolean }[] = [
  { key: "admins", label: "All admins", match: (role) => role !== "employee" },
  { key: "front_desk", label: "Front desk", match: (role) => role === "front_desk" },
  { key: "hr", label: "HR", match: (role) => role === "hr" },
  { key: "it", label: "IT", match: (role) => role === "it" || role === "super_admin" },
  { key: "employee", label: "Staff", match: (role) => role === "employee" },
]

// Dashboard access and permissions for each role.
const ACCESS_COLUMNS = ["Front desk", "HR", "IT"] as const
const ACCESS_ROWS: { area: string; access: [boolean, boolean, boolean] }[] = [
  { area: "My day and my attendance", access: [true, true, true] },
  { area: "Team attendance", access: [true, true, true] },
  { area: "Clock in employees", access: [true, true, false] },
  { area: "Employee work schedules", access: [false, true, true] },
  { area: "Work planning and handovers", access: [false, true, false] },
  { area: "Attendance reports", access: [true, true, true] },
  { area: "Employee data", access: [false, true, true] },
  { area: "Invite temporary staff", access: [false, true, true] },
  { area: "Reset employee passwords", access: [false, false, true] },
  { area: "Announcements", access: [false, true, true] },
  { area: "Agencies", access: [false, true, true] },
  { area: "QR codes", access: [false, false, true] },
  { area: "Users and roles", access: [false, false, true] },
]

function signInLabel(profile: Profile): string {
  if (profile.is_temporary_staff) return "Temporary staff password"
  if (profile.has_google && profile.has_password) return "Google or password"
  if (profile.has_google) return "Google"
  if (profile.has_password) return "Password"
  return "Not signed in yet"
}

function UsersPageContent() {
  const [profiles, setProfiles] = useState<Profile[]>([])
  const [isLoading, setIsLoading] = useState(true)
  const [currentUserId, setCurrentUserId] = useState<string | null>(null)
  const [filter, setFilter] = useState<Filter>("admins")
  const [search, setSearch] = useState("")
  const [page, setPage] = useState(1)
  const [managingId, setManagingId] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false
    Promise.all([api.me(), api.profiles()])
      .then(([me, data]) => {
        if (cancelled) return
        setCurrentUserId(me.id)
        setProfiles(data)
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setIsLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [])

  const handleRoleChange = async (id: string, role: Role) => {
    const previous = profiles
    setProfiles((prev) => prev.map((p) => (p.id === id ? { ...p, role } : p)))
    try {
      await api.updateProfileRole(id, role)
      toast.success("Role updated")
    } catch (error) {
      setProfiles(previous) // revert on failure
      toast.error(error instanceof ApiError ? error.message : "Failed to update role")
    }
  }

  const counts = useMemo(
    () => Object.fromEntries(FILTERS.map((f) => [f.key, profiles.filter((p) => f.match(p.role)).length])) as Record<Filter, number>,
    [profiles],
  )

  const visible = useMemo(() => {
    const active = FILTERS.find((f) => f.key === filter)!
    const term = search.trim().toLowerCase()
    return profiles
      .filter((p) => active.match(p.role))
      .filter((p) => !term || (p.full_name ?? "").toLowerCase().includes(term) || p.email.toLowerCase().includes(term))
      .sort((a, b) => (a.full_name ?? a.email).localeCompare(b.full_name ?? b.email))
  }, [profiles, filter, search])

  const totalPages = Math.max(1, Math.ceil(visible.length / PAGE_SIZE))
  const currentPage = Math.min(page, totalPages)
  const rows = visible.slice((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE)
  const managing = profiles.find((p) => p.id === managingId) ?? null

  return (
    <div className="flex flex-col gap-4">
      <PageHeader title="Users and roles" description="Who can see what in Clockit admin" className="pb-1">
        <SearchInput
          inputId="user-search"
          placeholder="Search admins"
          aria-label="Search by name or email"
          value={search}
          onChange={(e) => {
            setSearch(e.target.value)
            setPage(1)
          }}
          containerClassName="w-[280px] max-w-full flex-none"
        />
      </PageHeader>

      <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <SectionCard>
          <div className="p-6 pb-0">
            <SectionHeader icon={UsersRound} title="Admins" />
            <div className="flex flex-wrap gap-2 pt-4 pb-4">
              {FILTERS.map((f) => (
                <FilterChip
                  key={f.key}
                  active={filter === f.key}
                  onClick={() => {
                    setFilter(f.key)
                    setPage(1)
                  }}
                >
                  {f.label} {counts[f.key]}
                </FilterChip>
              ))}
            </div>
          </div>

          <div className="overflow-x-auto border-t border-line">
            <table className="w-full min-w-[640px] border-collapse text-left">
              <thead>
                <tr className="border-b border-line text-sm leading-5 text-ink-tertiary [&>th]:py-3 [&>th]:font-normal">
                  <th className="pl-6">Person</th>
                  <th>Role</th>
                  <th>Can see</th>
                  <th>Signs in with</th>
                  <th className="w-14 pr-6">
                    <span className="sr-only">Manage</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {rows.map((profile) => (
                  <tr key={profile.id} className="border-b border-line last:border-b-0 [&>td]:py-3.5">
                    <td className="max-w-0 w-[40%] pr-4 pl-6">
                      <PersonCell
                        name={profile.full_name ?? profile.email}
                        detail={profile.full_name ? profile.email : null}
                        avatarClassName="size-10"
                      />
                    </td>
                    <td className="pr-4">
                      <TonePill tone={ROLE_TONES[profile.role]}>{ROLE_LABELS[profile.role]}</TonePill>
                    </td>
                    <td className="pr-4 text-sm leading-5 text-ink">{ROLE_SCOPE[profile.role]}</td>
                    <td className="pr-4 text-sm leading-5 text-ink-secondary">{signInLabel(profile)}</td>
                    <td className="pr-6 text-right">
                      <button
                        type="button"
                        aria-label={`Manage ${profile.full_name ?? profile.email}`}
                        onClick={() => setManagingId(profile.id)}
                        className="inline-flex size-8 items-center justify-center rounded-full text-ink-tertiary transition-colors outline-none hover:bg-subtle hover:text-ink focus-visible:ring-3 focus-visible:ring-ring/40"
                      >
                        <MoreHorizontal className="size-5" aria-hidden="true" />
                      </button>
                    </td>
                  </tr>
                ))}
                {rows.length === 0 && (
                  <tr>
                    <td colSpan={5} className="py-14 text-center text-sm text-ink-tertiary">
                      {isLoading ? "Loading…" : search.trim() ? "No one matches that search." : "No one has this role yet."}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>

          <div className="p-6 pt-4">
            <Pager page={currentPage} pageSize={PAGE_SIZE} total={visible.length} onPageChange={setPage} className="pb-4" />
            <div className="flex items-center gap-3 rounded-[18px] border border-line bg-canvas p-4">
              <InitialsAvatar name="+" className="size-10 border border-line bg-card text-ink-tertiary" />
              <div className="min-w-0 flex-1">
                <p className="text-sm leading-5 font-medium text-ink">Adding an admin</p>
                <p className="text-[13px] leading-[18px] tracking-[0.1px] text-ink-tertiary">
                  Ask them to sign in to Clockit once. They appear under Staff, and you give them a role from there.
                </p>
              </div>
              {filter !== "employee" && (
                <FilterChip
                  className="h-10 border-line-strong px-[18px] text-[13px] text-ink"
                  onClick={() => {
                    setFilter("employee")
                    setPage(1)
                  }}
                >
                  Show staff
                </FilterChip>
              )}
            </div>
          </div>
        </SectionCard>

        <SectionCard>
          <div className="p-6">
            <SectionHeader icon={ShieldCheck} title="Role access" />
          </div>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[420px] border-collapse">
              <thead>
                <tr className="bg-canvas text-xs leading-4 font-semibold tracking-[0.2px] text-ink-secondary [&>th]:py-3.5">
                  <th className="pl-6 text-left">
                    <span className="sr-only">Area</span>
                  </th>
                  {ACCESS_COLUMNS.map((column) => (
                    <th key={column} className="w-[72px] px-1 text-center font-semibold last:pr-6">
                      {column}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {ACCESS_ROWS.map((row) => (
                  <tr key={row.area} className="border-b border-line">
                    <th scope="row" className="py-[22px] pr-3 pl-6 text-left text-sm leading-5 font-normal text-ink">
                      {row.area}
                    </th>
                    {row.access.map((allowed, i) => (
                      <td key={ACCESS_COLUMNS[i]} className="px-1 text-center last:pr-6">
                        {allowed ? (
                          <>
                            <Check className="mx-auto size-5 text-brand" aria-hidden="true" />
                            <span className="sr-only">Yes</span>
                          </>
                        ) : (
                          <>
                            <span aria-hidden="true" className="mx-auto block h-0.5 w-3 rounded-full bg-line" />
                            <span className="sr-only">No</span>
                          </>
                        )}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="p-6 pt-4 text-[13px] leading-[18px] tracking-[0.1px] text-ink-tertiary">
            Every role includes personal clock-in, clock-out, schedules, and attendance history.
            Superadmins have the same workspace access as IT.
          </p>
        </SectionCard>
      </div>

      <Dialog open={managing !== null} onOpenChange={(open) => !open && setManagingId(null)}>
        <DialogContent>
          {managing && (
            <>
              <DialogHeader>
                <DialogTitle>{managing.full_name ?? managing.email}</DialogTitle>
                <DialogDescription>
                  {managing.email} · joined {formatDate(managing.created_at)}
                </DialogDescription>
              </DialogHeader>
              <div className="grid gap-5 py-2">
                <div className="grid gap-2">
                  <p className="text-[13px] leading-[18px] font-semibold tracking-[0.1px] text-ink">Role</p>
                  <Select
                    value={managing.role}
                    onValueChange={(value) => value && handleRoleChange(managing.id, value as Role)}
                    disabled={managing.id === currentUserId || managing.is_traffic_mailbox || managing.is_temporary_staff}
                  >
                    <SelectTrigger aria-label="Role" className="w-full">
                      <SelectValue>{() => `${ROLE_LABELS[managing.role]} · ${ROLE_SCOPE[managing.role]}`}</SelectValue>
                    </SelectTrigger>
                    <SelectContent>
                      {ALL_ROLES.map((role) => (
                        <SelectItem key={role} value={role}>
                          {ROLE_LABELS[role]} · {ROLE_SCOPE[role]}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  {managing.is_temporary_staff && (
                    <p className="text-[13px] leading-[18px] text-ink-tertiary">
                      Temporary accounts use Staff access. Manage invitations in Employees.
                    </p>
                  )}
                  {managing.is_traffic_mailbox && (
                    <p className="text-[13px] leading-[18px] text-ink-tertiary">
                      This shared mailbox is limited to Staff access.
                    </p>
                  )}
                  {managing.id === currentUserId && (
                    <p className="text-[13px] leading-[18px] text-ink-tertiary">
                      You can&apos;t change your own role. Ask another IT admin.
                    </p>
                  )}
                </div>
                <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line pt-5">
                  <div>
                    <p className="text-[13px] leading-[18px] font-semibold tracking-[0.1px] text-ink">Sign-in</p>
                    <p className="text-[13px] leading-[18px] text-ink-tertiary">{signInLabel(managing)}</p>
                  </div>
                  {!managing.is_temporary_staff && <SetPasswordButton
                    email={managing.email}
                    description={
                      <>
                        Set or reset the password <b>{managing.email}</b> uses to sign in to the web dashboard.
                      </>
                    }
                    onSave={(password) => api.setProfilePassword(managing.id, password)}
                  />}
                </div>
              </div>
            </>
          )}
        </DialogContent>
      </Dialog>
    </div>
  )
}

export default function UsersPage() {
  return (
    <RequireRole allowed={USER_MANAGER_ROLES}>
      <UsersPageContent />
    </RequireRole>
  )
}
