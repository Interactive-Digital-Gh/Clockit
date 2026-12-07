import type { ReactNode } from "react"

import { cn } from "@/lib/utils"

const TICKS = Array.from({ length: 60 }, (_, index) => index)
const ARC_RADIUS = 148.75
const ARC_LENGTH = 2 * Math.PI * ARC_RADIUS

const TONES = {
  brand: "var(--hr-bg-brand)",
  warning: "var(--hr-status-warning-solid)",
  white: "#ffffff",
}

/** The clock face from the phone web view: a ring of minute ticks with an arc
 * that runs clockwise from twelve. `progress` is how far round it goes (0–1);
 * leave it out for the quiet, arc-less face used when a code is not valid.
 * `inverse` draws it in white for the blue sign-in panel. Size it with a
 * `size-*` class; the drawing scales with the box. */
export function ClockDial({
  progress,
  tone = "brand",
  muted = false,
  inverse = false,
  className,
  children,
}: {
  progress?: number
  tone?: keyof typeof TONES
  muted?: boolean
  inverse?: boolean
  className?: string
  children: ReactNode
}) {
  const fraction = progress == null ? null : Math.min(1, Math.max(0, progress))
  const angle = (fraction ?? 0) * 2 * Math.PI
  const knob = { x: 150 + ARC_RADIUS * Math.sin(angle), y: 150 - ARC_RADIUS * Math.cos(angle) }
  const color = TONES[inverse ? "white" : tone]
  const line = inverse ? "#ffffff" : "#141416"

  return (
    <div className={cn("relative size-[300px] shrink-0", className)}>
      {!inverse && <div
        aria-hidden="true"
        className={cn(
          "absolute inset-[4%] rounded-full border border-white",
          muted
            ? "bg-white/35 opacity-80 shadow-[0_16px_40px_-12px_rgba(0,0,0,0.04)]"
            : "bg-white/62 shadow-[0_24px_56px_-12px_rgba(33,75,146,0.12),inset_0_-6px_18px_rgba(33,75,146,0.06)]"
        )}
      />}
      <svg aria-hidden="true" viewBox="0 0 300 300" fill="none" className="absolute inset-0 size-full overflow-visible">
        <circle cx="150" cy="150" r="149.5" stroke={line} strokeOpacity={muted ? 0.05 : inverse ? 0.22 : 0.1} />
        {inverse && <circle cx="150" cy="150" r="120" stroke={line} strokeOpacity={0.14} />}
        {TICKS.map((tick) => {
          const major = tick % 5 === 0
          return (
            <line
              key={tick}
              x1="150"
              x2="150"
              y1="14"
              y2={major ? 24 : 18}
              stroke={line}
              strokeOpacity={muted ? 0.07 : inverse ? (major ? 0.8 : 0.4) : major ? 0.35 : 0.16}
              transform={`rotate(${tick * 6} 150 150)`}
            />
          )
        })}
        {fraction != null && (
          <>
            {[{ width: 4, opacity: 0.35, blur: true }, { width: 2.5, opacity: 1, blur: false }].map((arc) => (
              <circle
                key={arc.width}
                cx="150"
                cy="150"
                r={ARC_RADIUS}
                stroke={color}
                strokeOpacity={arc.opacity}
                strokeWidth={arc.width}
                strokeLinecap="round"
                strokeDasharray={`${fraction * ARC_LENGTH} ${ARC_LENGTH}`}
                transform="rotate(-90 150 150)"
                style={arc.blur ? { filter: "blur(4px)" } : undefined}
              />
            ))}
            <circle
              cx={knob.x}
              cy={knob.y}
              r="5.5"
              fill={inverse ? "none" : "white"}
              stroke={inverse ? "none" : color}
              strokeWidth="3"
              style={{ filter: "drop-shadow(0 2px 3px rgb(33 75 146 / 0.3))" }}
            />
          </>
        )}
      </svg>
      <div className="absolute inset-0 flex flex-col items-center text-center">{children}</div>
    </div>
  )
}
