import * as React from "react"

// Must be the exact query behind Tailwind's `md:` (48rem, not 768px): the
// sidebar's markup is picked here while its visibility is picked in CSS, and
// on phones whose browser font size isn't 16px the two disagreed — leaving
// neither the sidebar nor a working menu button on screen.
const DESKTOP_QUERY = "(min-width: 48rem)"

export function useIsMobile() {
  const [isMobile, setIsMobile] = React.useState<boolean | undefined>(undefined)

  React.useEffect(() => {
    const mql = window.matchMedia(DESKTOP_QUERY)
    const onChange = () => setIsMobile(!mql.matches)
    mql.addEventListener("change", onChange)
    onChange()
    return () => mql.removeEventListener("change", onChange)
  }, [])

  return !!isMobile
}
