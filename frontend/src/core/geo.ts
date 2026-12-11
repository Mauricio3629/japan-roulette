import { getPrefecture } from './japan'
import type { LatLng, Spot } from './types'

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

// ---------------------------------------------------------------- fares

/** Trains don't run in straight lines: rail distance is roughly 1.25× the crow-flies distance. */
const RAIL_DETOUR = 1.25
/** JR base fare is ~¥16.2/km on main lines; short hops cost at least ~¥170 (IC fare). */
const YEN_PER_KM = 16.2
const MIN_FARE_YEN = 170
/** Beyond ~100 km you'd usually ride a Shinkansen/limited express: add its surcharge. */
const EXPRESS_FROM_KM = 100
const EXPRESS_YEN_PER_KM = 12.5

/**
 * Rough one-way rail fare in yen from the origin to a spot. An estimate for filtering,
 * calibrated on real fares (Tokyo→Yokohama ≈ ¥550 vs ~¥490; Tokyo→Kyoto ≈ ¥13,000 vs ~¥14,000).
 */
export function estimateFareYen(origin: LatLng, spot: Pick<Spot, 'lat' | 'lng' | 'prefecture'>): number {
  const p = getPrefecture(spot.prefecture)
  const lat = typeof spot.lat === 'number' ? spot.lat : p.lat
  const lng = typeof spot.lng === 'number' ? spot.lng : p.lng
  const railKm = haversineKm(origin, { lat, lng }) * RAIL_DETOUR
  let fare = Math.max(MIN_FARE_YEN, railKm * YEN_PER_KM)
  if (railKm > EXPRESS_FROM_KM) fare += railKm * EXPRESS_YEN_PER_KM
  return Math.round(fare / 10) * 10
}

export function formatYen(amount: number): string {
  return `¥${amount.toLocaleString('en-US')}`
}

/** Largest budget we accept; anything above is almost certainly a typo. */
export const MAX_BUDGET_YEN = 100_000

/**
 * Parses what the user typed in the budget box. Accepts "1000", "1,000", "¥1000".
 * Returns null for empty (= no limit), or an error message for invalid input.
 */
export function parseBudgetYen(raw: string): { value: number | null } | { error: string } {
  const text = raw.trim().replace(/^¥/, '').replace(/,/g, '').trim()
  if (text === '') return { value: null }
  if (!/^\d+$/.test(text)) return { error: 'Use whole yen only, e.g. 1000' }
  const value = Number(text)
  if (value < MIN_FARE_YEN) return { error: `Minimum is ${formatYen(MIN_FARE_YEN)} (the cheapest train ride)` }
  if (value > MAX_BUDGET_YEN) return { error: `Maximum is ${formatYen(MAX_BUDGET_YEN)}` }
  return { value }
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
