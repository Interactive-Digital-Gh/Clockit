"use client"

import Image from "next/image"
import { useEffect, useState } from "react"

import { api } from "@/lib/api"

export function AgencyLogo({ agencyId, alt, className }: { agencyId?: string; alt: string; className?: string }) {
  const [url, setUrl] = useState<string | null>(null)

  useEffect(() => {
    let active = true
    let objectUrl: string | undefined
    api.agencyLogo(agencyId).then((blob) => {
      if (active && blob) {
        objectUrl = URL.createObjectURL(blob)
        setUrl(objectUrl)
      }
    }).catch(() => {
      // The adjacent agency name remains visible if its image cannot load.
    })
    return () => {
      active = false
      if (objectUrl) URL.revokeObjectURL(objectUrl)
    }
  }, [agencyId])

  if (!url) return null
  return <Image src={url} alt={alt} width={144} height={56} className={className} unoptimized />
}
