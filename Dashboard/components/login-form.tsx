"use client"

import { useCallback, useRef, useState } from "react"
import { useRouter } from "next/navigation"
import Script from "next/script"
import { cn } from "@/lib/utils"
import { Input } from "@/components/ui/input"
import { api, ApiError } from "@/lib/api"
import { toast } from "sonner"
import { Eye, EyeOff, Loader2 } from "lucide-react"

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
  heading?: string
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
// - Password: for profiles that had a password set via /dashboard/users →
//   POST /auth/login/password. Independent of Google.
// - Google (production path): GIS button → ID token → POST /auth/google/admin.
export function LoginForm({ className, redirectTo, heading = "Sign in to Clockit", ...props }: LoginFormProps) {
  const router = useRouter()
  const [email, setEmail] = useState("")
  const [password, setPassword] = useState("")
  const [showPassword, setShowPassword] = useState(false)
  const [isLoading, setIsLoading] = useState(false)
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
  }, [finishLogin])

  const handlePasswordLogin = async (e: React.FormEvent) => {
    e.preventDefault()
    if (rejected || !email || !password) return
    setIsLoading(true)
    try {
      await api.passwordLogin(email, password)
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

  const title = (
    <h1 className="max-w-[9ch] font-heading lg:max-w-none text-[32px] leading-10 font-bold tracking-[-0.5px] text-ink">{heading}</h1>
  )
  const help = (
    <p className="text-center text-[13px] leading-[18px] tracking-[0.1px] text-ink-tertiary lg:text-left">
      Trouble signing in? Contact HR.<span className="max-lg:hidden"> Admins sign in here too and see their dashboard after.</span>
    </p>
  )

  return (
    <form onSubmit={handlePasswordLogin} className={cn("flex flex-col", className)} {...props}>
      {GOOGLE_CLIENT_ID && (
        <Script src="https://accounts.google.com/gsi/client" onReady={initGoogle} />
      )}

      {rejected && (
        <>
          {title}
          <p role="alert" className="mt-3 max-w-[330px] text-base leading-6 text-danger-text">
            {rejected.email ? `${rejected.email} can’t be used here.` : "That Google account can’t be used here."}{" "}
            {rejected.reason} Sign in with your work Google account instead.
          </p>
          <div className="mt-auto flex flex-col gap-[13px] pt-10 lg:mt-0">
            <button type="button" className={primaryButton} onClick={() => setRejected(null)}>
              Use another account
            </button>
            {help}
          </div>
        </>
      )}

      {/* Stays mounted while an account is rejected so Google's button survives the round trip. */}
      {/* Phones lead with the password form; from lg up Google comes first, so every block carries its place. */}
      <div className={cn("flex flex-1 flex-col", rejected && "hidden")}>
        {title}
        <p className="mt-3 max-w-[330px] text-base leading-6 text-ink-secondary lg:mt-5 lg:max-w-none">
          <span className="lg:hidden">Use your work email or Google account. This browser remembers you for 90 days.</span>
          <span className="max-lg:hidden">Use your work account.</span>
        </p>

        <div className="mt-6 flex flex-col gap-2 lg:order-3">
          <label htmlFor="email" className={fieldLabel}>Work email</label>
          <Input
            id="email"
            type="email"
            inputMode="email"
            autoComplete="email"
            autoCapitalize="none"
            autoCorrect="off"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            className={fieldInput}
          />
        </div>
        <div className="mt-3 flex flex-col gap-2 lg:order-4">
          <label htmlFor="password" className={fieldLabel}>Password</label>
          <div className="relative">
            <Input
              id="password"
              type={showPassword ? "text" : "password"}
              autoComplete="current-password"
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className={cn(fieldInput, "pr-13")}
            />
            <button
              type="button"
              aria-label={showPassword ? "Hide password" : "Show password"}
              aria-controls="password"
              className="absolute inset-y-0 right-0 flex w-13 cursor-pointer items-center justify-center rounded-r-xl text-ink-tertiary hover:text-ink focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring"
              onClick={() => setShowPassword((visible) => !visible)}
            >
              {showPassword ? (
                <EyeOff aria-hidden="true" className="size-[18px]" />
              ) : (
                <Eye aria-hidden="true" className="size-[18px]" />
              )}
            </button>
          </div>
        </div>
        <button
          type="button"
          className="mt-2 cursor-pointer self-end rounded lg:order-5 lg:mt-3 text-[13px] leading-[18px] font-semibold tracking-[0.1px] text-brand outline-none hover:underline focus-visible:ring-3 focus-visible:ring-ring/40"
          onClick={() => toast.info("Passwords are reset by an administrator. Ask HR or IT to set a new one for you.")}
        >
          Forgot password?
        </button>

        <button type="submit" className={cn(primaryButton, "mt-4 lg:order-6 lg:mt-6")} disabled={isLoading}>
          {isLoading ? (
            <>
              <Loader2 aria-hidden="true" className="size-4 animate-spin" />
              Signing in…
            </>
          ) : (
            "Sign in"
          )}
        </button>

        <div className="mt-[22px] flex items-center gap-3 lg:order-2 lg:mt-6 text-[13px] leading-[18px] tracking-[0.1px] text-ink-tertiary">
          <span className="h-px flex-1 bg-line" />
          or
          <span className="h-px flex-1 bg-line" />
        </div>

        <div className="mt-4 flex min-h-11 justify-center lg:order-1 lg:mt-9" ref={googleButtonRef}>
          {!GOOGLE_CLIENT_ID && (
            <p className="self-center text-sm text-ink-tertiary">Google sign-in isn&apos;t configured yet.</p>
          )}
        </div>
        <div className="mt-[13px] lg:order-7 lg:mt-6">{help}</div>
      </div>
    </form>
  )
}
