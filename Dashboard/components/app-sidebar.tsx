"use client"

import * as React from "react"
import {
  BarChart3,
  Calendar,
  CalendarDays,
  ChevronRight,
  ChevronsUpDown,
  Clock,
  Home,
  LayoutGrid,
  LogOut,
  type LucideIcon,
  MapPin,
  Megaphone,
  QrCode,
  Route,
  ShieldCheck,
  UsersRound,
} from "lucide-react"
import { usePathname, useRouter } from "next/navigation"
import Link from "next/link"
import Image from "next/image"

import { Sidebar, SidebarContent, SidebarFooter, SidebarHeader, useSidebar } from "@/components/ui/sidebar"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { InitialsAvatar } from "@/components/ui/section-card"
import { ReportIssueDialog } from "@/components/report-issue-dialog"
import { api } from "@/lib/api"
import { cn } from "@/lib/utils"
import { useProfile } from "@/hooks/use-profile"
import { ADMIN_ROLES, USER_MANAGER_ROLES, VIEW_ALL_ROLES, type Role } from "@/lib/types"

const ROLE_LABELS: Record<Role, string> = {
  super_admin: "Super administrator",
  it: "IT administrator",
  hr: "HR manager",
  front_desk: "Front desk",
  traffic: "Traffic",
  employee: "Employee",
}

interface NavItem {
  href: string
  label: string
  icon: LucideIcon
}

const navRow =
  "flex h-12 w-full items-center gap-3 rounded-[14px] px-[18px] text-left text-base leading-6 text-ink-secondary transition-colors outline-none hover:bg-canvas hover:text-ink focus-visible:ring-3 focus-visible:ring-ring/40 [&>svg]:size-5 [&>svg]:shrink-0 [&>svg]:text-ink-tertiary"

export function ClockitLogo({ className }: { className?: string }) {
  return (
    <span className={cn("flex items-center gap-2.5", className)}>
      <Image src="/clockit-mark.png" alt="" width={32} height={32} className="size-8 object-contain" priority />
      <span className="font-heading text-xl leading-7 font-semibold tracking-[-0.2px] text-ink">Clockit</span>
    </span>
  )
}

export function AppSidebar({ ...props }: React.ComponentProps<typeof Sidebar>) {
  const pathname = usePathname()
  const router = useRouter()
  const { setOpenMobile } = useSidebar()
  const { profile } = useProfile()

  const navGroups = React.useMemo<NavItem[][]>(() => {
    if (!profile) return []
    const isAdmin = ADMIN_ROLES.includes(profile.role)
    const canViewAll = VIEW_ALL_ROLES.includes(profile.role)
    const canViewTraffic = profile.role === "traffic" || !!profile.traffic_coverage

    const main: NavItem[] = []
    if (isAdmin) main.push({ href: "/dashboard", label: "Overview", icon: LayoutGrid })
    else if (profile.role === "front_desk" || profile.role === "employee") main.push({ href: "/dashboard", label: "Today", icon: Home })
    if (canViewAll) main.push({ href: "/dashboard/attendance", label: "Attendance", icon: Calendar })
    if (canViewTraffic) {
      // Staff covering Traffic keep their own "Today"; the Traffic manager's home is this one.
      main.push(profile.role === "traffic"
        ? { href: "/dashboard/traffic", label: "Today", icon: Home }
        : { href: "/dashboard/traffic", label: "Traffic", icon: Route })
      main.push({ href: "/dashboard/traffic/schedules", label: "WFH schedules", icon: CalendarDays })
    }
    if (canViewAll || canViewTraffic) main.push({ href: "/dashboard/reports", label: "Reports", icon: BarChart3 })
    // Everyone keeps their own attendance, whatever else they can see.
    main.push({ href: "/dashboard/me", label: "My attendance", icon: Clock })

    const management: NavItem[] = []
    if (isAdmin) {
      management.push({ href: "/dashboard/employees", label: "Employees", icon: UsersRound })
      management.push({ href: "/dashboard/notifications", label: "Announcements", icon: Megaphone })
      if (profile.role !== "hr") management.push({ href: "/dashboard/qr-code", label: "QR codes", icon: QrCode })
      management.push({ href: "/dashboard/agencies", label: "Agencies", icon: MapPin })
    }
    if (USER_MANAGER_ROLES.includes(profile.role)) {
      management.push({ href: "/dashboard/users", label: "Users and roles", icon: ShieldCheck })
    }

    return [main, management].filter((group) => group.length > 0)
  }, [profile])

  const handleLogout = () => {
    api.logout()
    router.push("/login")
    router.refresh()
  }

  const roleLabel = ROLE_LABELS[profile?.role ?? "front_desk"]

  return (
    <Sidebar collapsible="offcanvas" variant="sidebar" style={{ borderRightWidth: 0 }} {...props}>
      <SidebarHeader className="px-8 pt-9 pb-0">
        <Link href="/dashboard" onClick={() => setOpenMobile(false)} className="w-fit rounded-lg outline-none focus-visible:ring-3 focus-visible:ring-ring/40">
          <ClockitLogo />
        </Link>
      </SidebarHeader>

      <SidebarContent className="gap-6 px-6 pt-[52px]">
        {navGroups.map((group, index) => (
          <nav key={index} aria-label={index === 0 ? "Main" : "Management"}>
            <ul className="flex flex-col gap-1">
              {group.map((item) => {
                const isActive = pathname === item.href
                return (
                  <li key={item.href} className="relative">
                    {isActive && (
                      <span
                        aria-hidden="true"
                        className="absolute top-1/2 -left-6 h-7 w-1 -translate-y-1/2 rounded-r bg-brand-700"
                      />
                    )}
                    <Link
                      href={item.href}
                      aria-current={isActive ? "page" : undefined}
                      onClick={() => setOpenMobile(false)}
                      className={cn(
                        navRow,
                        isActive &&
                          "btn-action border border-white/35 font-medium text-white hover:bg-transparent hover:text-white [&>svg]:text-white"
                      )}
                    >
                      <item.icon aria-hidden="true" />
                      <span className="flex-1 truncate">{item.label}</span>
                      {isActive && <ChevronRight aria-hidden="true" className="size-4! text-white/75!" />}
                    </Link>
                  </li>
                )
              })}
            </ul>
          </nav>
        ))}
      </SidebarContent>

      <SidebarFooter className="gap-1 px-6 pt-4 pb-6">
        {profile && (
          <ReportIssueDialog
            source="Dashboard"
            trigger={
              <button type="button" className={navRow}>
                <ShieldCheck aria-hidden="true" />
                <span className="flex-1 truncate">Help and support</span>
              </button>
            }
          />
        )}
        <DropdownMenu>
          <DropdownMenuTrigger
            render={
              <button
                type="button"
                className="mt-2 flex h-[68px] w-full items-center gap-3 rounded-2xl border border-line bg-canvas px-[13px] text-left transition-colors outline-none hover:border-line-strong focus-visible:ring-3 focus-visible:ring-ring/40"
              />
            }
          >
            <InitialsAvatar
              name={profile?.full_name || profile?.email}
              tone="inverse"
              className="size-10 text-xs leading-4 tracking-[0.2px]"
            />
            <span className="flex min-w-0 flex-1 flex-col">
              <span className="truncate text-sm leading-5 font-medium text-ink">{profile?.full_name || "Account"}</span>
              <span className="truncate text-[13px] leading-[18px] tracking-[0.1px] text-ink-tertiary">{roleLabel}</span>
            </span>
            <ChevronsUpDown aria-hidden="true" className="size-4 shrink-0 text-ink-tertiary" />
          </DropdownMenuTrigger>
          <DropdownMenuContent className="min-w-[232px] shadow-lg" side="top" align="start" sideOffset={8}>
            <DropdownMenuGroup>
              <DropdownMenuLabel className="px-2 py-1.5 text-xs font-normal text-muted-foreground">
                {profile?.email ?? "Account"} · {roleLabel}
              </DropdownMenuLabel>
            </DropdownMenuGroup>
            <DropdownMenuSeparator />
            <DropdownMenuItem
              onClick={handleLogout}
              className="cursor-pointer space-x-2 text-destructive focus:bg-destructive/10 focus:text-destructive"
            >
              <LogOut className="size-4" />
              <span>Log out</span>
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </SidebarFooter>
    </Sidebar>
  )
}
