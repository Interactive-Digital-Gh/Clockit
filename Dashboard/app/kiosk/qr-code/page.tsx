"use client"

import { useEffect, useRef, useState, useSyncExternalStore } from "react"
import Image from "next/image"
import { format } from "date-fns"
import { Check, Maximize, Minimize, QrCode, ScanLine, type LucideIcon } from "lucide-react"

import { StyledQrCode } from "@/components/qr-code-display"
import { api } from "@/lib/api"
import type { AttendanceQrToken } from "@/lib/types"

import { watchQr } from "@/lib/qr-refresh"

import styles from "./kiosk.module.css"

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

/** Public, login-free front-desk display. No dashboard chrome — this route is
 * outside the auth gate (see Dashboard/proxy.ts) so a kiosk screen can show
 * it without ever signing in. Polls the token and swaps it in place whenever
 * the admin-configured rotation interval causes it to change.
 *
 * The screen has no account, so it cannot know where it stands: name the
 * place in the address, e.g. /kiosk/qr-code?site=Accra%20HQ&desk=Reception. */
export default function KioskQrCodePage() {
  const [qr, setQr] = useState<AttendanceQrToken | null>(null)
  const [misses, setMisses] = useState(0)
  const [now, setNow] = useState<Date | null>(null)
  const [fullscreenError, setFullscreenError] = useState(false)
  const fullscreen = useSyncExternalStore(subscribeToFullscreen, getFullscreenState, () => "unavailable")
  const query = useSyncExternalStore(subscribeToNothing, getQuery, () => "")
  const screenRef = useRef<HTMLElement>(null)
  const missesRef = useRef(0)

  useEffect(() => watchQr(api.qrDisplay, (data) => {
    setQr(data)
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

  // The clock starts after mount so the server-rendered page carries no time of its own.
  useEffect(() => {
    const tick = () => setNow(new Date())
    const first = setTimeout(tick, 0)
    const id = setInterval(tick, 5000)
    return () => {
      clearTimeout(first)
      clearInterval(id)
    }
  }, [])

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

  const params = new URLSearchParams(query)
  const site = params.get("site")?.trim().slice(0, 40) || null
  const desk = params.get("desk")?.trim().slice(0, 40) || null
  const stale = misses >= STALE_AFTER_MISSES
  const state = qr && !stale ? "live" : "waiting"
  const time = now ? format(now, "HH:mm") : ""

  return (
    <main ref={screenRef} className={styles.screen} data-site={site ? "true" : "false"}>
      <div className={styles.info}>
        <div className={styles.header}>
          <div className={styles.company} role="img" aria-label="The Ninani Group">
            <span className={styles.companyBlock} />
            <span className={styles.companyName} aria-hidden="true">
              The<br />Ninani<br />Group
            </span>
          </div>
          <div className={styles.headerSide}>
            {fullscreen !== "unavailable" && (
              <div>
                <button type="button" className={styles.fullscreenButton} onClick={toggleFullscreen}>
                  {fullscreen === "active" ? (
                    <><Minimize size={16} aria-hidden="true" /> Exit fullscreen</>
                  ) : (
                    <><Maximize size={16} aria-hidden="true" /> Fullscreen</>
                  )}
                </button>
                {fullscreenError && (
                  <p className={styles.fullscreenError} role="status">
                    Fullscreen is unavailable here. Use your browser’s fullscreen controls.
                  </p>
                )}
              </div>
            )}
            <span className={styles.clock}>{time}</span>
          </div>
        </div>

        <div className={styles.heading}>
          <h1 className={`font-heading ${styles.title}`}>Scan to clock in</h1>
          {site && <p className={`font-heading ${styles.site}`}>{site}</p>}
          <p className={styles.meta}>
            <span className={styles.metaDot} data-state={state} aria-hidden="true" />
            <span>
              {[desk, now && format(now, "EEEE, d MMMM")].filter(Boolean).join(" · ")}
              {now && <span className={styles.metaTime}> · {time}</span>}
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
        <div className={`font-heading ${styles.stageBrand}`}>
          <Image src="/clockit-mark.png" alt="" width={45} height={45} className={styles.stageMark} />
          Clockit
        </div>
        <p className={styles.live} data-state={state} role="status">
          <span className={styles.liveDot} aria-hidden="true" />
          {state === "live" ? "Live" : qr ? "Reconnecting" : stale ? "Connecting" : "Loading"}
        </p>

        <div className={styles.qr} role="img" aria-label={qr ? "Scan this QR code to clock in" : "Loading QR code"}>
          {qr ? (
            <StyledQrCode value={qr.token} size={640} variant="kiosk" className={styles.code} />
          ) : (
            <div className={styles.placeholder} />
          )}
        </div>

        <p className={styles.caption}>
          {stale
            ? qr ? "Connection interrupted. Showing the last code." : "Connecting to the server. Please wait."
            : "Point your camera here"}
        </p>
      </section>
    </main>
  )
}
