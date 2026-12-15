import { useCallback, useEffect, useState } from 'react'
import { BUILTIN_STATIONS } from '../core/japan'
import type { LatLng, Station, UserSettings } from '../core/types'

export type Origin =
  | { kind: 'gps'; coords: LatLng }
  | { kind: 'station'; station: Station; coords: LatLng }

/**
 * GPS is kept in memory only (never sent to the server). The chosen station is part of the
 * user's saved settings.
 */
export function useOrigin(settings: UserSettings) {
  const [gps, setGps] = useState<LatLng | null>(null)
  const [useGps, setUseGps] = useState(false)

  const requestGps = useCallback(
    (): Promise<boolean> =>
      new Promise((resolve) => {
        if (!navigator.geolocation) return resolve(false)
        navigator.geolocation.getCurrentPosition(
          (pos) => {
            setGps({ lat: pos.coords.latitude, lng: pos.coords.longitude })
            setUseGps(true)
            resolve(true)
          },
          () => {
            setUseGps(false)
            resolve(false)
          },
          { enableHighAccuracy: false, timeout: 8000, maximumAge: 300_000 },
        )
      }),
    [],
  )

  useEffect(() => {
    void requestGps()
  }, [requestGps])

  const allStations = [...BUILTIN_STATIONS, ...settings.customStations]
  const station = allStations.find((s) => s.id === settings.activeStationId) ?? BUILTIN_STATIONS[0]!

  const origin: Origin =
    useGps && gps ? { kind: 'gps', coords: gps } : { kind: 'station', station, coords: { lat: station.lat, lng: station.lng } }

  return { origin, allStations, requestGps, stopGps: () => setUseGps(false) }
}
