"use client"

import * as React from "react"
import { Input } from "@/components/ui/input"
import { Search } from "lucide-react"
import { useFocusShortcut } from "@/hooks/use-focus-shortcut"
import { cn } from "@/lib/utils"

interface SearchInputProps extends React.InputHTMLAttributes<HTMLInputElement> {
  inputId: string
  shortcutKey?: string
  containerClassName?: string
  showShortcutHint?: boolean
}

export function SearchInput({
  inputId,
  shortcutKey = "f",
  containerClassName,
  showShortcutHint = false,
  className,
  placeholder = "Search",
  ...props
}: SearchInputProps) {
  useFocusShortcut(inputId, shortcutKey)

  return (
    <div className={cn("relative flex-1 max-w-sm", containerClassName)}>
      <Search className="pointer-events-none absolute top-1/2 left-4 z-10 size-[18px] -translate-y-1/2 text-ink-tertiary" />
      <Input
        id={inputId}
        placeholder={placeholder}
        className={cn(
          "h-11 rounded-full border-line bg-card pl-11 text-sm shadow-control placeholder:text-ink-tertiary",
          showShortcutHint && "pr-12",
          className
        )}
        {...props}
      />
      {showShortcutHint && (
        <div className="absolute right-3 top-1/2 -translate-y-1/2 flex items-center gap-1.5 opacity-50 select-none pointer-events-none">
          <kbd className="px-1.5 py-0.5 bg-muted rounded text-[10px] font-mono">⌘</kbd>
          <kbd className="px-1.5 py-0.5 bg-muted rounded text-[10px] font-mono">{shortcutKey.toUpperCase()}</kbd>
        </div>
      )}
    </div>
  )
}
