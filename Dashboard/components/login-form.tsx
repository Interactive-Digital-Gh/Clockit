"use client"

import { useCallback, useRef, useState } from "react"
import { useRouter } from "next/navigation"
import Link from "next/link"
import Script from "next/script"
import { cn } from "@/lib/utils"
import { Input } from "@/components/ui/input"
import { api, ApiError } from "@/lib/api"
import { toast } from "sonner"
import { ChevronDown, Eye, EyeOff, Loader2, LockKeyhole } from "lucide-react"

import { reportDiagnostic } from "@/lib/client-diagnostics"

const GOOGLE_CLIENT_ID = process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID

// Minimal typing for the Google Identity Services global.
declare global {
  interface Window {
    google?: {
      accounts: {
        id: {
          initialize: (config: {
            client_id: string
            callback: (response: { credential: string }) => void
          }) => void
          renderButton: (parent: HTMLElement, options: Record<string, unknown>) => void
        }
      }
    }
  }
}

interface LoginFormProps extends React.ComponentPropsWithoutRef<"form"> {
  /** Where to land after a successful sign-in — e.g. a QR scan link (/scan?t=...)
   * that redirected here to authenticate first. Defaults to the dashboard home. */
  redirectTo?: string
  openPasswordSignIn?: boolean
}

/** The address inside a Google ID token, to name the account that was turned away. */
function emailOf(credential: string): string | null {
  try {
    const payload = credential.split(".")[1].replace(/-/g, "+").replace(/_/g, "/")
    const email = JSON.parse(atob(payload)).email
    return typeof email === "string" ? email : null
  } catch {
    return null
  }
}

const fieldLabel = "text-sm leading-5 font-semibold tracking-[0.1px] text-ink"
const fieldInput =
  "h-[52px] rounded-xl border-line-strong bg-white px-4 text-base leading-6 text-ink shadow-none md:text-base lg:h-14 lg:rounded-2xl lg:border-line lg:bg-canvas"
const primaryButton =
  "flex h-14 w-full cursor-pointer items-center justify-center gap-2 rounded-full bg-brand text-sm leading-5 font-semibold tracking-[0.1px] text-white shadow-[0_12px_14px_rgba(33,75,146,0.28),inset_0_1px_0_rgba(255,255,255,0.22)] transition-colors outline-none hover:bg-brand-700 focus-visible:ring-3 focus-visible:ring-ring/40 disabled:cursor-default disabled:opacity-70"

// Sign-in options:
// - Password: for provisioned accounts and invited staff who have completed setup.
// - Google (production path): GIS button → ID token → POST /auth/google/admin.
export function LoginForm({ className, redirectTo, openPasswordSignIn, ...props }: LoginFormProps) {
  const router = useRouter()
  const [email, setEmail] = useState("")
  const [password, setPassword] = useState("")
  const [showPassword, setShowPassword] = useState(false)
  const [isLoading, setIsLoading] = useState(false)
  const [googleStatus, setGoogleStatus] = useState<"loading" | "ready" | "error">("loading")
  /** A Google account the server turned away: who it was and why. */
  const [rejected, setRejected] = useState<{ email: string | null; reason: string } | null>(null)
  const googleButtonRef = useRef<HTMLDivElement>(null)

  const finishLogin = useCallback(() => {
    toast.success("Signed in")
    router.push(redirectTo ?? "/dashboard")
    router.refresh()
  }, [router, redirectTo])

  const initGoogle = useCallback(() => {
    if (!GOOGLE_CLIENT_ID || !window.google || !googleButtonRef.current) return
    window.google.accounts.id.initialize({
      client_id: GOOGLE_CLIENT_ID,
      callback: async ({ credential }) => {
        reportDiagnostic("google_started")
        setIsLoading(true)
        try {
          await api.googleLogin(credential)
          reportDiagnostic("google_success")
          finishLogin()
        } catch (error: unknown) {
          reportDiagnostic("google_failed", error, error instanceof ApiError ? error.status : undefined)
          if (error instanceof ApiError && error.status === 403) {
            setRejected({ email: emailOf(credential), reason: error.message })
          } else {
            toast.error(error instanceof Error ? error.message : "Google sign-in failed")
          }
          setIsLoading(false)
        }
      },
    })
    // GIS wants a fixed pixel width, not a percentage — a hardcoded value
    // overflows on narrow phones (most scans of the front-desk QR land here),
    // so size it to whatever room the column actually has instead. Google
    // clamps to its own [200, 400] range regardless.
    const width = Math.min(googleButtonRef.current.offsetWidth || 320, 400)
    window.google.accounts.id.renderButton(googleButtonRef.current, {
      theme: "outline",
      size: "large",
      width,
      text: "continue_with",
      shape: "pill",
      logo_alignment: "center",
    })
    setGoogleStatus("ready")
  }, [finishLogin])

  const handlePasswordLogin = async (e: React.FormEvent) => {
    e.preventDefault()
    if (isLoading || rejected || !email.trim() || !password) return
    setIsLoading(true)
    try {
      await api.passwordLogin(email.trim(), password)
      finishLogin()
    } catch (error: unknown) {
      const message =
        error instanceof ApiError && error.status === 401
          ? "Incorrect email or password."
          : error instanceof Error
            ? error.message
            : "Could not sign in"
      toast.error(message)
      setIsLoading(false)
    }
  }

  return (
    <form onSubmit={handlePasswordLogin} className={cn("flex flex-col", className)} {...props}>
      {GOOGLE_CLIENT_ID && <Script src="https://accounts.google.com/gsi/client" onReady={initGoogle} onError={() => setGoogleStatus("error")} />}
      <section aria-label="Google sign-in" className="rounded-[28px] bg-brand px-6 py-7 text-white shadow-[0_16px_42px_rgba(27,61,116,0.1)] sm:px-8 sm:py-9">
        <p className="text-[10px] font-semibold tracking-[1.6px] text-white/80">YOUR WORK ACCOUNT</p>
        <h1 className="mt-6 max-w-[10ch] font-heading text-[37px] leading-[1.14] font-semibold tracking-[-1.3px] sm:text-[43px]">Sign in<br />with Google.</h1>
        <p className="mt-[18px] text-[15px] leading-[1.65] text-white/80">Use the Google account linked to your <strong className="font-semibold text-white">official work email.</strong></p>
        {rejected && <div className="mt-6 space-y-4">
          <p role="alert" className="rounded-xl bg-white p-4 text-sm leading-6 text-danger-text">
            {rejected.email ? `${rejected.email} can’t be used here.` : "That Google account can’t be used here."}{" "}{rejected.reason} Choose your official work Google account instead.
          </p>
          <button type="button" className="flex min-h-11 w-full items-center justify-center rounded-full bg-white px-4 text-sm font-semibold text-brand outline-none focus-visible:ring-3 focus-visible:ring-white/60" onClick={() => setRejected(null)}>Use another account</button>
        </div>}
        {/* Keep Google's rendered button mounted when recovering from a rejected account. */}
        <div className={cn("mt-[30px]", rejected && "hidden")}>
          <div className="flex min-h-11 w-full justify-center" ref={googleButtonRef} inert={isLoading} aria-busy={isLoading} />
          {(!GOOGLE_CLIENT_ID || googleStatus === "error") && <p role="alert" className="mt-2 text-sm leading-6 text-white/90">
            {GOOGLE_CLIENT_ID ? "Google sign-in couldn’t load. Check your connection and reload this page." : "Google sign-in is temporarily unavailable. Please contact HR or IT."}
          </p>}
          {GOOGLE_CLIENT_ID && googleStatus === "loading" && <p role="status" className="flex items-center justify-center gap-2 text-sm text-white/90"><Loader2 aria-hidden="true" className="size-4 animate-spin" />Loading Google sign-in…</p>}
          {isLoading && <p role="status" className="mt-3 flex items-center justify-center gap-2 text-sm text-white/90"><Loader2 aria-hidden="true" className="size-4 animate-spin" />Signing in…</p>}
        </div>
        <p className="mt-[18px] flex items-center gap-2 text-[11px] leading-5 text-white/85"><LockKeyhole aria-hidden="true" className="size-3.5 shrink-0" />No separate Clockit password needed.</p>
      </section>
      <p className="mx-2 mt-[18px] text-xs leading-[1.65] text-ink-tertiary">
        On Google’s account chooser, select your work account rather than a personal account.
        {redirectTo?.startsWith("/scan") && " After sign-in, you’ll return to clock in."}
      </p>
      <details open={openPasswordSignIn || undefined} className={cn("group mt-7 border-t border-line pt-4", rejected && "hidden")}>
        <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between rounded text-[13px] font-semibold text-ink-tertiary outline-none focus-visible:ring-3 focus-visible:ring-ring/40 [&::-webkit-details-marker]:hidden">
          Sign in with email and password<ChevronDown aria-hidden="true" className="size-4 transition-transform group-open:rotate-180" />
        </summary>
        <div className="pb-2 pt-3">
          <p className="text-xs leading-5 text-ink-tertiary">Use the email address linked to your Clockit password. If you were invited with a personal email, enter that address.</p>
          <div className="mt-5 flex flex-col gap-2">
            <label htmlFor="email" className={fieldLabel}>Email</label>
            <Input id="email" type="email" inputMode="email" autoComplete="email" autoCapitalize="none" autoCorrect="off" value={email} onChange={(event) => setEmail(event.target.value)} className={fieldInput} disabled={isLoading} />
          </div>
          <div className="mt-4 flex flex-col gap-2">
            <label htmlFor="password" className={fieldLabel}>Clockit password</label>
            <div className="relative">
              <Input id="password" type={showPassword ? "text" : "password"} autoComplete="current-password" autoCapitalize="none" autoCorrect="off" spellCheck={false} value={password} onChange={(event) => setPassword(event.target.value)} className={cn(fieldInput, "pr-13")} disabled={isLoading} />
              <button type="button" aria-label={showPassword ? "Hide password" : "Show password"} aria-controls="password" className="absolute inset-y-0 right-0 flex w-13 cursor-pointer items-center justify-center rounded-r-xl text-ink-tertiary outline-none focus-visible:ring-2 focus-visible:ring-ring" onClick={() => setShowPassword((visible) => !visible)} disabled={isLoading}>
                {showPassword ? <EyeOff aria-hidden="true" className="size-[18px]" /> : <Eye aria-hidden="true" className="size-[18px]" />}
              </button>
            </div>
          </div>
          <button type="button" className="mt-3 flex min-h-11 cursor-pointer items-center rounded text-[13px] font-semibold text-brand outline-none hover:underline focus-visible:ring-3 focus-visible:ring-ring/40" onClick={() => toast.info("Contact HR or IT for help with your password.")}>Forgot password?</button>
          <button type="submit" className={cn(primaryButton, "mt-3")} disabled={isLoading || !email.trim() || !password}>
            {isLoading ? <><Loader2 aria-hidden="true" className="size-4 animate-spin" />Signing in…</> : "Sign in manually"}
          </button>
        </div>
      </details>
      <Link href="/login/setup" className="mt-3 inline-flex min-h-11 items-center self-start rounded text-[13px] font-semibold text-brand outline-none hover:underline focus-visible:ring-3 focus-visible:ring-ring/40">Set up an invited account</Link>
      <p className="mt-auto pt-8 text-center text-[11px] leading-5 text-ink-tertiary lg:mt-0">Need help signing in? <span className="font-semibold text-brand">Contact HR or IT.</span></p>
    </form>
  )
}
