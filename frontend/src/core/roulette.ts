import { estimateFareYen, estimateTravelMinutes } from './geo'
import type { LatLng, Spot, Vibe } from './types'

export interface RouletteFilters {
  prefecture: string | 'ALL'
  vibe: Vibe | 'ALL'
  maxMinutes: number | 'ALL'
  /** Max one-way fare in yen; null = no limit. A budget includes everything cheaper. */
  maxFareYen: number | null
  excludeVisited: boolean
  favoritesOnly: boolean
}

export const DEFAULT_FILTERS: RouletteFilters = {
  prefecture: 'ALL',
  vibe: 'ALL',
  maxMinutes: 'ALL',
  maxFareYen: null,
  excludeVisited: true,
  favoritesOnly: false,
}

export function eligibleSpots(spots: Spot[], f: RouletteFilters, origin: LatLng): Spot[] {
  return spots.filter((s) => {
    if (s.excluded) return false // "Not for me" is never spun, whatever the filters say
    if (f.excludeVisited && s.visited) return false
    if (f.favoritesOnly && !s.favorite) return false
    if (f.prefecture !== 'ALL' && s.prefecture !== f.prefecture) return false
    if (f.vibe !== 'ALL' && s.vibe !== f.vibe) return false
    if (f.maxMinutes !== 'ALL' && estimateTravelMinutes(origin, s) > f.maxMinutes) return false
    if (f.maxFareYen != null && estimateFareYen(origin, s) > f.maxFareYen) return false
    return true
  })
}

export interface SpinResult {
  winner: Spot
  recentWinnerIds: string[]
}

/**
 * Zero-repeat pick: never repeats the current winner, and cycles through the whole
 * pool before any spot can come up again. `random` is injectable for tests.
 */
export function pickWinner(
  pool: Spot[],
  recentWinnerIds: string[],
  currentWinnerId: string | null,
  random: () => number = Math.random,
): SpinResult | null {
  if (pool.length === 0) return null
  let recent = recentWinnerIds.filter((id) => pool.some((s) => s.id === id))
  let candidates = pool.filter((s) => !recent.includes(s.id) && s.id !== currentWinnerId)
  if (candidates.length === 0) {
    recent = []
    candidates = pool.filter((s) => s.id !== currentWinnerId)
    if (candidates.length === 0) candidates = pool
  }
  const winner = candidates[Math.floor(random() * candidates.length)]!
  const next = [...recent, winner.id]
  while (next.length > Math.max(1, pool.length - 1)) next.shift()
  return { winner, recentWinnerIds: next.slice(-200) }
}
