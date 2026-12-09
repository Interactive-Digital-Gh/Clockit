"use client"

import { useEffect, useRef } from "react"
import QRCodeStyling from "qr-code-styling"

// Shared styling so the admin preview and the printable sign use the exact
// same visual code — ink-colored rounded modules, level-H error correction
// (30% tolerance) so the centered logo never breaks scannability.
function buildQrCode(value: string, size: number, variant: QrVariant = "brand") {
  // The kiosk screen shows the code bare: square modules, brand-blue eyes, no logo.
  if (variant === "kiosk") {
    return new QRCodeStyling({
      width: size,
      height: size,
      type: "svg",
      data: value,
      margin: 8,
      qrOptions: { errorCorrectionLevel: "H" },
      dotsOptions: { type: "square", color: "#26262b" },
      cornersSquareOptions: { type: "extra-rounded", color: "#26262b" },
      cornersDotOptions: { type: "extra-rounded", color: "#214b92" },
      backgroundOptions: { color: "#ffffff" },
    })
  }
  return new QRCodeStyling({
    width: size,
    height: size,
    type: "svg",
    data: value,
    margin: 8,
    qrOptions: { errorCorrectionLevel: "H" },
    imageOptions: { hideBackgroundDots: true, imageSize: 0.32, margin: 6, crossOrigin: "anonymous" },
    dotsOptions: { type: "rounded", color: "#141416" },
    cornersSquareOptions: { type: "extra-rounded", color: "#141416" },
    cornersDotOptions: { type: "dot", color: "#141416" },
    backgroundOptions: { color: "#ffffff" },
    image: "/clockit-mark.png",
  })
}

type QrVariant = "brand" | "kiosk"

interface QrCodeCanvasProps {
  value: string
  size?: number
  variant?: QrVariant
  className?: string
}

/** Renders the styled, scannable QR code — ink rounded modules + centered logo. */
export function StyledQrCode({ value, size = 220, variant = "brand", className }: QrCodeCanvasProps) {
  const containerRef = useRef<HTMLDivElement>(null)
  const qrRef = useRef<QRCodeStyling | null>(null)

  useEffect(() => {
    if (!containerRef.current) return
    const qr = buildQrCode(value, size, variant)
    qrRef.current = qr
    containerRef.current.innerHTML = ""
    qr.append(containerRef.current)
    return () => {
      qrRef.current = null
    }
  }, [value, size, variant])

  return <div ref={containerRef} className={className} data-qr-container />
}

/** Triggers a PNG download of the same code, rendered at print resolution. */
export function downloadQrCode(value: string, filename = "attendance-qr-code.png") {
  const qr = buildQrCode(value, 1024)
  qr.download({ name: filename.replace(/\.png$/, ""), extension: "png" })
}
