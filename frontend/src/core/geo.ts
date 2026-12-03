import { getPrefecture } from './japan'
import type { FareTier, LatLng, Spot } from './types'

export function haversineKm(a: LatLng, b: LatLng): number {
  const R = 6371
  const toRad = (d: number) => (d * Math.PI) / 180
  const dLat = toRad(b.lat - a.lat)
  const dLng = toRad(b.lng - a.lng)
  const h =
    Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2
  return R * 2 * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h))
}

function spotCoords(spot: Pick<Spot, 'lat' | 'lng' | 'prefecture'>): LatLng {
  if (typeof spot.lat === 'number' && typeof spot.lng === 'number') return { lat: spot.lat, lng: spot.lng }
  const p = getPrefecture(spot.prefecture)
  return { lat: p.lat, lng: p.lng }
}

/** Rough door-to-door rail estimate. Good enough to filter; not a timetable. */
export function estimateTravelMinutes(origin: LatLng, spot: Pick<Spot, 'lat' | 'lng' | 'prefecture'>): number {
  const km = haversineKm(origin, spotCoords(spot))
  if (km < 3) return Math.max(12, Math.round(km * 6 + 10))
  if (km < 35) return Math.round(km * 2.1 + 14)
  if (km < 120) return Math.round(km * 1.15 + 22)
  return Math.round(km * 0.45 + 55) // Shinkansen / limited express
}

export function fareTier(origin: LatLng, spot: Pick<Spot, 'lat' | 'lng' | 'prefecture'>): FareTier {
  const km = haversineKm(origin, spotCoords(spot))
  if (km <= 14) return 'LOW'
  if (km <= 48) return 'MID'
  return 'HIGH'
}

export const FARE_LABEL: Record<FareTier, string> = {
  LOW: 'Under ¥400',
  MID: '¥400 – ¥1,000',
  HIGH: '¥1,000+',
}

export function googleMapsUrl(spot: Pick<Spot, 'name' | 'city' | 'prefecture' | 'placeId'>): string {
  const base = 'https://www.google.com/maps/search/?api=1&query='
  if (spot.placeId?.startsWith('ChIJ')) {
    return `${base}${encodeURIComponent(`${spot.name} ${spot.city}`)}&query_place_id=${encodeURIComponent(spot.placeId)}`
  }
  return base + encodeURIComponent(`${spot.name}, ${spot.city}, ${spot.prefecture}, Japan`)
}

export function imageSearchUrl(spot: Pick<Spot, 'name' | 'city' | 'prefecture'>): string {
  return 'https://www.google.com/search?tbm=isch&q=' + encodeURIComponent(`${spot.name} ${spot.city} ${spot.prefecture} Japan`)
}
