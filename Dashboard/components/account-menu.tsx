"use client"

import { useId } from "react"
import { useRouter } from "next/navigation"
import { LogOut, ShieldCheck } from "lucide-react"

import { ReportIssueDialog } from "@/components/report-issue-dialog"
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
import { api } from "@/lib/api"
import { toast } from "sonner"
import type { Profile } from "@/lib/types"

/** The avatar on the phone pages, which have no sidebar: opens help and log out. */
export function AccountMenu({ profile }: { profile: Profile | null }) {
  const router = useRouter()
  const helpId = useId()

  const logout = async () => {
    try {
      await api.logout()
      router.replace("/login")
      router.refresh()
    } catch {
      toast.error("Could not sign out. Please try again.")
    }
  }

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger
          render={
            <button
              type="button"
              aria-label="Account menu"
              className="shrink-0 cursor-pointer rounded-full outline-none focus-visible:ring-3 focus-visible:ring-ring/40"
            />
          }
        >
          <InitialsAvatar
            name={profile?.full_name || profile?.email}
            className="size-9 border border-line bg-white text-sm leading-5 font-medium tracking-normal text-ink"
          />
        </DropdownMenuTrigger>
        <DropdownMenuContent className="min-w-[232px] shadow-lg" side="bottom" align="end" sideOffset={8}>
          <DropdownMenuGroup>
            <DropdownMenuLabel className="px-2 py-1.5 text-xs font-normal text-muted-foreground">
              <span className="block text-sm font-medium text-ink">{profile?.full_name || "Account"}</span>
              <span className="block wrap-anywhere">{profile?.email}</span>
            </DropdownMenuLabel>
          </DropdownMenuGroup>
          <DropdownMenuSeparator />
          <DropdownMenuItem
            className="h-10 cursor-pointer space-x-2"
            onClick={() => document.getElementById(helpId)?.click()}
          >
            <ShieldCheck className="size-4" />
            <span>Help and support</span>
          </DropdownMenuItem>
          <DropdownMenuItem
            onClick={logout}
            className="h-10 cursor-pointer space-x-2 text-destructive focus:bg-destructive/10 focus:text-destructive"
          >
            <LogOut className="size-4" />
            <span>Log out</span>
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      {/* Lives outside the menu so the dialog survives the menu closing. */}
      <ReportIssueDialog
        source="Dashboard"
        trigger={<button id={helpId} type="button" tabIndex={-1} aria-hidden="true" className="hidden" />}
      />
    </>
  )
}
