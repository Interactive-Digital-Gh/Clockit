"use client"

import { useEffect, useRef, useState, useSyncExternalStore } from "react"
import { format } from "date-fns"
import { Check, Maximize, Minimize, QrCode, ScanLine, type LucideIcon } from "lucide-react"

import { StyledQrCode } from "@/components/qr-code-display"
import { ClockitLogo } from "@/components/clockit-logo"
import { api } from "@/lib/api"
import { watchQr } from "@/lib/qr-refresh"

import { ChristmasKiosk } from "./christmas-kiosk"
import christmas from "./christmas.module.css"
import classic from "./kiosk.module.css"

// A handful of consecutive failed polls before we say anything — a single
// blip (dev-server restart, brief network hiccup) shouldn't alarm whoever's
// watching the screen; the code shown is still valid until it visibly changes.
const STALE_AFTER_MISSES = 3
// This is an unattended screen — nobody's going to walk over and hit refresh
// after a deploy. Polling only picks up new QR *data*; a full reload is the
// only way an open tab ever sees new *code* (layout/copy changes like this
// page's own styling). Frequent enough that a deploy shows up on its own
// within minutes, rare enough not to be disruptive.
const RELOAD_INTERVAL_MS = 10 * 60 * 1000

const STEPS: { icon: LucideIcon; title: string; text: string }[] = [
  { icon: ScanLine, title: "Open your camera", text: "Any phone camera that reads QR codes." },
  { icon: QrCode, title: "Point at the code", text: "Hold steady until a link pops up." },
  { icon: Check, title: "Tap the link, then Clock in", text: "First time? Sign in with your work Google account." },
]

function subscribeToFullscreen(onChange: () => void) {
  document.addEventListener("fullscreenchange", onChange)
  return () => document.removeEventListener("fullscreenchange", onChange)
}

function getFullscreenState() {
  if (!document.fullscreenEnabled) return "unavailable"
  return document.fullscreenElement ? "active" : "available"
}

const subscribeToNothing = () => () => {}
const getQuery = () => window.location.search

function formatCountdown(seconds: number) {
  const hours = Math.floor(seconds / 3600)
  const minutes = Math.floor(seconds / 60) % 60
  const parts = []
  if (hours > 0) parts.push(`${hours}h`)
  if (hours > 0 || minutes > 0) parts.push(`${minutes}m`)
  parts.push(`${seconds % 60}s`)
  return parts.join(" ")
}

/** Public, login-free front-desk display. No dashboard chrome — this route is
 * outside the auth gate (see Dashboard/proxy.ts) so a kiosk screen can show
 * it without ever signing in. Polls the token and swaps it in place whenever
 * the admin-configured rotation interval causes it to change.
 *
 * The screen has no account, so it cannot know where it stands: name the
 * place in the address, e.g. /kiosk/qr-code?site=Accra%20HQ&desk=Reception.
 * Set theme=christmas or theme=classic to override the seasonal default. */
export default function KioskQrCodePage() {
  const [qr, setQr] = useState<{ token: string; expiresAt: number | null } | null>(null)
  const [misses, setMisses] = useState(0)
  const [now, setNow] = useState<Date | null>(null)
  const [fullscreenError, setFullscreenError] = useState(false)
  const fullscreen = useSyncExternalStore(subscribeToFullscreen, getFullscreenState, () => "unavailable")
  const query = useSyncExternalStore(subscribeToNothing, getQuery, () => "")
  const screenRef = useRef<HTMLElement>(null)
  const missesRef = useRef(0)

  useEffect(() => watchQr(api.qrDisplay, (data) => {
    const receivedAt = new Date()
    const seconds = data.expires_in_seconds
    const expiresAt = typeof seconds === "number" && Number.isFinite(seconds)
      ? receivedAt.getTime() + Math.ceil(seconds * 1000)
      : null
    setQr({ token: data.token, expiresAt })
    setNow(receivedAt)
    missesRef.current = 0
    setMisses(0)
  }, () => {
    missesRef.current += 1
    setMisses(missesRef.current)
  }), [])

  useEffect(() => {
    const id = setInterval(() => {
      // A page reload exits browser fullscreen. QR polling can keep running in place.
      if (!document.fullscreenElement) window.location.reload()
    }, RELOAD_INTERVAL_MS)
    return () => clearInterval(id)
  }, [])

  const expiresAt = qr?.expiresAt ?? null
  // Tick when the displayed second changes, including the exact expiry of a partial second.
  useEffect(() => {
    function tick() {
      const current = new Date()
      setNow(current)
      const msLeft = expiresAt === null ? 0 : expiresAt - current.getTime()
      timer = setTimeout(tick, msLeft > 0 ? msLeft % 1000 || 1000 : 1000)
    }
    let timer = setTimeout(tick, 0)
    return () => clearTimeout(timer)
  }, [expiresAt])

  async function toggleFullscreen() {
    const screen = screenRef.current
    if (!screen) return
    setFullscreenError(false)
    try {
      if (document.fullscreenElement) {
        await document.exitFullscreen()
      } else {
        await screen.requestFullscreen({ navigationUI: "hide" })
      }
    } catch {
      setFullscreenError(true)
    }
  }

  // Wait for the display's local clock before painting either theme.
  if (!now) return null

  const params = new URLSearchParams(query)
  const site = params.get("site")?.trim().slice(0, 40) || null
  const desk = params.get("desk")?.trim().slice(0, 40) || null
  const stale = misses >= STALE_AFTER_MISSES
  const remaining = expiresAt !== null ? Math.max(0, Math.ceil((expiresAt - now.getTime()) / 1000)) : null
  const expired = remaining === 0
  const activeQr = expired ? null : qr
  let status = activeQr ? "Live" : "Loading"
  let caption = "Point your camera here"
  if (stale) {
    status = qr ? "Reconnecting" : "Connecting"
    caption = qr ? "Connection interrupted. Showing the last code." : "Connecting to the server. Please wait."
  }
  if (expired) {
    if (!stale) status = "Refreshing"
    caption = "Code expired. Waiting for a new code."
  }
  const state = status === "Live" ? "live" : "waiting"
  const theme = params.get("theme")
  const festive = theme === "christmas" || (theme !== "classic" && now.getMonth() === 11)
  const styles = festive ? christmas : classic
  const fullscreenLabel = fullscreen === "active" ? "Exit fullscreen" : "Fullscreen"
  const FullscreenIcon = fullscreen === "active" ? Minimize : Maximize

  const company = (
    <div className={styles.company} role="img" aria-label="The Ninani Group">
      <span className={styles.companyBlock} />
      <span className={styles.companyName} aria-hidden="true">
        The<br />Ninani<br />Group
      </span>
    </div>
  )
  const fullscreenControl = fullscreen !== "unavailable" && (
    <div>
      <button
        type="button"
        className={styles.fullscreenButton}
        onClick={toggleFullscreen}
        aria-label={fullscreenLabel}
        title={fullscreenLabel}
      >
        <FullscreenIcon size={16} aria-hidden="true" />
        {!festive && fullscreenLabel}
      </button>
      {fullscreenError && (
        <p className={styles.fullscreenError} role="status">
          Fullscreen is unavailable here. Use your browser’s fullscreen controls.
        </p>
      )}
    </div>
  )
  const live = (
    <p className={styles.live} data-state={state} role="status">
      <span className={styles.liveDot} aria-hidden="true" />
      {status}
    </p>
  )
  const code = (
    <div className={styles.qr} role="img" aria-label={activeQr ? "Scan this QR code to clock in" : "Loading QR code"}>
      {activeQr ? (
        <StyledQrCode value={activeQr.token} size={640} variant="kiosk" className={styles.code} />
      ) : (
        <div className={styles.placeholder} />
      )}
    </div>
  )
  const expiry = remaining !== null && remaining > 0 ? (
    <p className={styles.caption} role="timer">
      Expires in <strong>{formatCountdown(remaining)}</strong>
    </p>
  ) : (
    <p className={styles.caption}>{caption}</p>
  )

  if (festive) {
    return (
      <main ref={screenRef} className={styles.screen}>
        <ChristmasKiosk
          now={now}
          location={[site, desk].filter(Boolean).join(" · ")}
          company={company}
          fullscreen={fullscreenControl}
          code={code}
          live={live}
          expiry={expiry}
        />
      </main>
    )
  }

  const time = format(now, "HH:mm")
  return (
    <main ref={screenRef} className={styles.screen} data-site={site ? "true" : "false"}>
      <div className={styles.info}>
        <div className={styles.header}>
          {company}
          <div className={styles.headerSide}>
            {fullscreenControl}
            <span className={styles.clock}>{time}</span>
          </div>
        </div>

        <div className={styles.heading}>
          <h1 className={`font-heading ${styles.title}`}>Scan to clock in</h1>
          {site && <p className={`font-heading ${styles.site}`}>{site}</p>}
          <p className={styles.meta}>
            <span className={styles.metaDot} data-state={state} aria-hidden="true" />
            <span>
              {[desk, format(now, "EEEE, d MMMM")].filter(Boolean).join(" · ")}
              <span className={styles.metaTime}> · {time}</span>
            </span>
          </p>
        </div>

        <ol className={styles.steps}>
          {STEPS.map((step, index) => (
            <li key={step.title} className={styles.step}>
              <span className={styles.stepIcon}><step.icon aria-hidden="true" /></span>
              <span className={styles.stepNumber} aria-hidden="true">{index + 1}</span>
              <p className={`font-heading ${styles.stepTitle}`}>{step.title}</p>
              <p className={styles.stepText}>{step.text}</p>
            </li>
          ))}
        </ol>

        <p className={styles.note}>
          Use your own phone. Photos of this screen won’t work. Need help? Ask the front desk.
        </p>
      </div>

      <section className={styles.stage} aria-label="Clock-in code">
        <ClockitLogo className={`${styles.stageBrand} text-white`} />
        {live}
        {code}
        {expiry}
      </section>
    </main>
  )
}
