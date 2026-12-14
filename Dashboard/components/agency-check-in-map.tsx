"use client"

import { useEffect, useRef, useState } from "react"
import { circle, circleMarker, control, latLng, map, tileLayer, type Circle, type CircleMarker, type Map } from "leaflet"
import "leaflet/dist/leaflet.css"

export default function AgencyCheckInMap({ latitude, longitude, radius }: {
  latitude: number
  longitude: number
  radius: number
}) {
  const containerRef = useRef<HTMLDivElement>(null)
  const layersRef = useRef<{ view: Map; area: Circle; office: CircleMarker } | null>(null)
  const [tileStatus, setTileStatus] = useState<"loading" | "ready" | "unavailable">("loading")

  useEffect(() => {
    const container = containerRef.current
    if (!container) return

    const view = map(container, {
      preferCanvas: true,
      scrollWheelZoom: false,
      zoomAnimation: false,
      zoomControl: false,
      maxZoom: 19,
    })
    control.zoom({ position: "topright" }).addTo(view)
    control.scale({ imperial: false }).addTo(view)
    view.attributionControl.setPrefix(false)

    const tiles = tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
      maxZoom: 19,
      referrerPolicy: "strict-origin",
      updateWhenIdle: true,
    })
    let receivedTile = false
    tiles.on("loading", () => { receivedTile = false })
    tiles.on("tileload", () => {
      receivedTile = true
      setTileStatus("ready")
    })
    tiles.on("load", () => {
      if (!receivedTile) setTileStatus("unavailable")
    })
    tiles.addTo(view)

    const brand = getComputedStyle(container).getPropertyValue("--hr-bg-brand").trim()
    const area = circle([0, 0], { radius: 0, color: brand, weight: 2, fillOpacity: 0.16, interactive: false }).addTo(view)
    const office = circleMarker([0, 0], { radius: 6, color: "white", weight: 2, fillColor: brand, fillOpacity: 1, interactive: false }).addTo(view)
    layersRef.current = { view, area, office }

    const observer = new ResizeObserver(() => view.invalidateSize({ debounceMoveend: true }))
    observer.observe(container)
    return () => {
      layersRef.current = null
      observer.disconnect()
      tiles.off("loading tileload load")
      view.remove()
    }
  }, [])

  useEffect(() => {
    // Wait for coordinate edits to settle before requesting tiles for the new location.
    const timer = window.setTimeout(() => {
      const layers = layersRef.current
      if (!layers) return

      const center = latLng(latitude, longitude)
      layers.area.setLatLng(center).setRadius(Math.max(0, radius))
      layers.office.setLatLng(center)
      layers.view.fitBounds(center.toBounds(Math.max(2, radius * 2)), { padding: [34, 42], animate: false })
    }, 250)
    return () => window.clearTimeout(timer)
  }, [latitude, longitude, radius])

  return (
    <>
      <div ref={containerRef} role="region" aria-label="Street map of the office and check-in area" className="absolute inset-0 z-0" />
      {tileStatus !== "ready" && (
        <div className="pointer-events-none absolute inset-0 z-10 grid place-items-center">
          <p role="status" className="rounded-full bg-card px-3 py-1.5 text-xs font-medium text-ink-secondary shadow-control">
            {tileStatus === "loading" ? "Loading map…" : "Street map is temporarily unavailable."}
          </p>
        </div>
      )}
    </>
  )
}
