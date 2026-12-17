import { useState, type ReactNode } from "react"
import localFont from "next/font/local"
import { format } from "date-fns"
import { MapPin, Pause, Play } from "lucide-react"

import { ClockitLogo } from "@/components/clockit-logo"
import styles from "./christmas.module.css"

const greatVibes = localFont({
  src: "../../fonts/GreatVibes-Regular.woff2",
  weight: "400",
  preload: false,
  fallback: ["cursive"],
})

function ChristmasGreeting() {
  return (
    <svg className={styles.greeting} viewBox="0 0 600 218" role="img" aria-label="Merry Christmas">
      <defs>
        <linearGradient id="champagne" x2="0" y2="1">
          <stop stopColor="#ffe09a" />
          <stop offset=".36" stopColor="#fff6d9" />
          <stop offset=".68" stopColor="#ffc86d" />
          <stop offset=".87" stopColor="#e4a04e" />
        </linearGradient>
        <path id="spark" d="M0-15 Q1-1 11 0 Q1 1 0 15 Q-1 1-11 0 Q-1-1 0-15" />
      </defs>
      <g fill="#ffda91">
        <path d="M78 35l84-1v2zM522 35l-84-1v2z" />
        <use href="#spark" x="172" y="35" />
        <use href="#spark" x="428" y="35" />
      </g>
      <text x="307" y="47" textAnchor="middle" fill="#fff2d7" fontFamily="Georgia, serif"
        fontSize="36" letterSpacing="14">MERRY</text>
      <text className={greatVibes.className} x="294" y="179" textAnchor="middle" fontSize="145"
        fill="url(#champagne)" stroke="url(#champagne)" strokeWidth="1.1">Christmas</text>
    </svg>
  )
}

// Bulbs in the 1672 × 941 building artwork, from the roofline down to the garden.
const lights = [
  [72, 540], [262, 479], [415, 425], [571, 376], [664, 342], [796, 396],
  [158, 555], [386, 483], [456, 678], [647, 693], [688, 719], [899, 710],
  [940, 622], [1087, 531], [1065, 581], [1122, 625], [1040, 692], [1116, 739], [1185, 679],
]

interface ChristmasKioskProps {
  now: Date
  location: string
  company: ReactNode
  fullscreen: ReactNode
  code: ReactNode
  live: ReactNode
  expiry: ReactNode
}

export function ChristmasKiosk({ now, location, company, fullscreen, code, live, expiry }: ChristmasKioskProps) {
  const [paused, setPaused] = useState(false)
  const MotionIcon = paused ? Play : Pause
  const motionLabel = paused ? "Resume lights" : "Pause lights"

  return (
    <>
      <div className={styles.scene} data-paused={paused} aria-hidden="true">
        {/* Let the sky gradient show through the blue areas of the scene. */}
        <svg width="0" height="0">
          <filter id="evening-sky" colorInterpolationFilters="sRGB">
            <feColorMatrix values="
              1 0  0 0 0
              0 1  0 0 0
              0 0  1 0 0
              4 0 -4 1 0" />
          </filter>
        </svg>
        {lights.map(([x, y], index) => (
          <span
            key={x}
            className={styles.light}
            style={{
              left: `${x / 1672 * 100}%`,
              top: `${y / 941 * 100}%`,
              animationDelay: `-${index * 3.7}s`,
            }}
          />
        ))}
      </div>
      <header className={styles.header}>
        {company}
        <ClockitLogo className={`${styles.brand} text-white`} />
        <div className={styles.date}>{format(now, "EEEE, d MMMM")}</div>
        <div className={styles.shortDate}>{format(now, "EEE, d MMM")}</div>
        <time className={styles.clock}>{format(now, "HH:mm")}</time>
        <button
          type="button"
          className={styles.motionButton}
          aria-label={motionLabel}
          title={motionLabel}
          onClick={() => setPaused(!paused)}
        >
          <MotionIcon aria-hidden="true" />
        </button>
        {fullscreen}
      </header>

      <div className={styles.welcome} data-location={!!location}>
        <ChristmasGreeting />
        {location && (
          <p className={styles.location}>
            <MapPin aria-hidden="true" />
            {location}
          </p>
        )}
      </div>

      <section className={styles.stage} aria-label="Clock-in code">
        <h1 className={styles.title}>Scan to clock in</h1>
        <p className={styles.instructions}>Scan with your camera, then tap the link.</p>
        {code}
        <div className={styles.footer}>
          {live}
          {expiry}
        </div>
      </section>
    </>
  )
}
