import { ClockitLogo } from "@/components/clockit-logo"
import { LoginBrandPanel } from "@/components/login-brand-panel"
import { LoginForm } from "@/components/login-form"

import { loginDestination } from "@/lib/session"

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string }>
}) {
  const { next } = await searchParams
  const redirectTo = loginDestination(next)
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
