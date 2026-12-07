"use client"

import { useEffect, useState } from "react"
import Image from "next/image"
import { format } from "date-fns"

import { ClockDial } from "@/components/clock-dial"

/** The blue panel beside the desktop sign-in form, with the time running on its dial. */
export function LoginBrandPanel({ className }: { className?: string }) {
  // The clock starts after mount so the server-rendered page carries no time of its own.
  const [now, setNow] = useState<Date | null>(null)

  useEffect(() => {
    const tick = () => setNow(new Date())
    const first = setTimeout(tick, 0)
    const id = setInterval(tick, 5000)
    return () => {
      clearTimeout(first)
      clearInterval(id)
    }
  }, [])

  return (
    <aside className={className}>
      <div className="surface-ink relative flex h-full min-h-[640px] flex-col overflow-hidden rounded-[32px] p-12 text-white">
        <p className="flex items-center gap-3 font-heading text-[26px] leading-9 font-semibold tracking-[-0.26px]">
          <Image src="/clockit-mark.png" alt="" width={42} height={42} className="size-[42px] object-contain" priority />
          Clockit
        </p>
        <div className="flex flex-1 items-center justify-center py-10">
          <ClockDial inverse progress={now ? now.getMinutes() / 60 : 0} className="size-[min(500px,46vh)]">
            <p className="m-auto text-[clamp(64px,13vh,120px)] leading-none font-extralight tracking-[-0.03em] whitespace-nowrap">
              {now ? format(now, "HH:mm") : "––:––"}
            </p>
          </ClockDial>
        </div>
        <h2 className="font-heading text-[28px] leading-9 font-bold tracking-[-0.4px]">Clock in from your desk.</h2>
        <p className="mt-5 text-base leading-6 text-white/80">
          For your home days. On office days, scan the code at reception.
        </p>
      </div>
    </aside>
  )
}
