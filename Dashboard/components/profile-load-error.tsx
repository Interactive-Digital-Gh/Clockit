"use client"

import { WifiOff } from "lucide-react"

/** Shown when the signed-in profile couldn't be loaded, so the page is never left blank. */
export function ProfileLoadError({ onRetry }: { onRetry: () => void }) {
  return (
    <div role="alert" className="flex flex-col items-center justify-center gap-3 py-24 text-center">
      <WifiOff aria-hidden="true" className="h-10 w-10 text-muted-foreground" />
      <div>
        <p className="font-medium text-foreground">We couldn&apos;t load your account</p>
        <p className="text-sm text-muted-foreground">Check your connection and try again.</p>
      </div>
      <button
        type="button"
        className="cursor-pointer rounded-full bg-brand px-5 py-2.5 text-sm font-semibold text-white outline-none hover:bg-brand-700 focus-visible:ring-3 focus-visible:ring-ring/40"
        onClick={onRetry}
      >
        Try again
      </button>
    </div>
  )
}
