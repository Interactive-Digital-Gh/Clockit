import type React from "react"
import { AppSidebar } from "@/components/app-sidebar"
import { ClockitLogo } from "@/components/clockit-logo"
import { SidebarProvider, SidebarTrigger } from "@/components/ui/sidebar"
import { NetworkSetupBanner } from "@/components/network-setup-banner"

export default function DashboardLayout({ children }: { children: React.ReactNode }) {
  return (
    <SidebarProvider
      className="h-svh overflow-hidden bg-background"
      style={{ "--sidebar-width": "280px" } as React.CSSProperties}
    >
      <AppSidebar />
      <div className="flex min-w-0 flex-1 flex-col md:py-3 md:pr-3">
        {/* The sidebar is a drawer below md, so this bar only exists to open it. */}
        <header className="flex h-14 shrink-0 items-center gap-3 px-4 md:hidden">
          {/* A bordered, full-size tap target: the bare ghost icon was easy to miss on phones. */}
          <SidebarTrigger
            aria-label="Open menu"
            className="size-10 shrink-0 rounded-xl border border-line bg-white text-ink dark:bg-transparent dark:text-white"
          />
          <ClockitLogo className="dark:text-white" />
        </header>
        <main className="relative min-h-0 flex-1 overflow-x-hidden overflow-y-auto border-line bg-canvas shadow-[0_6px_24px_-8px_rgba(33,75,146,0.04)] max-md:border-t md:rounded-3xl md:border">
          <div className="flex min-h-full flex-col gap-5 bg-[url(/panel-wash.svg)] bg-[length:100%_1093px] bg-no-repeat px-4 pt-5 pb-8 md:px-[31px] md:pt-[27px]">
            <NetworkSetupBanner />
            {children}
          </div>
        </main>
      </div>
    </SidebarProvider>
  )
}
