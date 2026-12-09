import { ClockitLogo } from "@/components/clockit-logo"
import { LoginBrandPanel } from "@/components/login-brand-panel"
import { LoginForm } from "@/components/login-form"

// Only ever a same-origin relative path (e.g. "/scan?t=..."), never a full
// URL — `next` comes from a query param an attacker could craft, and this is
// the one place it enters the app, so sanitize it here rather than trust it
// downstream. A bare "/" prefix (and not "//", which browsers treat as
// protocol-relative to another host) is what makes it safe to hand to
// router.push().
function sanitizeNext(next: string | undefined): string | undefined {
  if (!next || !next.startsWith("/") || next.startsWith("//")) return undefined
  return next
}

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string }>
}) {
  const { next } = await searchParams
  const redirectTo = sanitizeNext(next)
  // Phones get the single column; from lg up the blue panel sits beside the form.
  return (
    <div className="bg-phone-wash plain-from-lg flex min-h-dvh overflow-x-hidden lg:p-6">
      <LoginBrandPanel className="hidden w-[45%] max-w-[780px] shrink-0 lg:block" />
      <div className="mx-auto flex w-full max-w-[393px] flex-col px-5 pt-4 pb-5 sm:pt-12 lg:max-w-[560px] lg:justify-center lg:py-10">
        <ClockitLogo className="lg:hidden" />
        <LoginForm
          redirectTo={redirectTo}
          heading={redirectTo?.startsWith("/scan") ? "Sign in to clock in" : "Sign in to Clockit"}
          className="mt-[54px] flex-1 lg:mt-0 lg:flex-none"
        />
      </div>
    </div>
  )
}
