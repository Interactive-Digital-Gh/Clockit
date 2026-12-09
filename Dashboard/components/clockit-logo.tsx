import { cn } from "@/lib/utils"

export function ClockitLogo({ className }: { className?: string }) {
  return (
    <span className={cn("inline-flex shrink-0 items-center gap-[0.5em] font-heading text-xl leading-[1.4] font-semibold tracking-[-0.01em] text-brand-700", className)}>
      <span aria-hidden="true" className="size-[1.6em] shrink-0 bg-current mask-[url(/clockit-mark.png)] mask-contain mask-center mask-no-repeat forced-color-adjust-none" />
      Clockit
    </span>
  )
}
