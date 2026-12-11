import { describe, expect, it, vi } from 'vitest'
import { ApiError, createApiClient } from './api'
import { estimateTravelMinutes, fareTier, googleMapsUrl } from './geo'
import { detectPrefecture, validateCityPrefecture } from './japan'
import { DEFAULT_FILTERS, eligibleSpots, pickWinner, type SpinResult } from './roulette'
import type { Spot } from './types'

const TOKYO_STATION = { lat: 35.6812, lng: 139.7671 }

function spot(id: string, extra: Partial<Spot> = {}): Spot {
  return {
    id, placeId: '', name: `Spot ${id}`, city: 'Shibuya-ku', prefecture: 'Tokyo', vibe: 'Food & Ramen',
    description: '', note: '', lat: 35.658, lng: 139.7016, rating: 4.6, reviewCount: 10, photoNames: [],
    favorite: false, visited: false, source: 'places', createdAt: null, updatedAt: null, ...extra,
  }
}

describe('japan', () => {
  it('detects prefectures from messy ward names', () => {
    expect(detectPrefecture('Taito-ku (Asakusa)')).toBe('Tokyo')
    expect(detectPrefecture('Shibuya Ward')).toBe('Tokyo')
    expect(detectPrefecture('鎌倉')).toBe('Kanagawa')
    expect(detectPrefecture('Nowhere-ville')).toBeNull()
  })
  it('rejects mismatched pairs', () => {
    const r = validateCityPrefecture('Kamakura', 'Tokyo')
    expect(r.valid).toBe(false)
    expect(validateCityPrefecture('Unknown Place', 'Tokyo').valid).toBe(true)
  })
})

describe('geo', () => {
  it('estimates nearby vs far trips', () => {
    expect(estimateTravelMinutes(TOKYO_STATION, spot('a'))).toBeLessThan(40)
    const kyoto = spot('k', { prefecture: 'Kyoto', lat: 35.0116, lng: 135.7681 })
    expect(estimateTravelMinutes(TOKYO_STATION, kyoto)).toBeGreaterThan(180)
    expect(fareTier(TOKYO_STATION, kyoto)).toBe('HIGH')
  })
  it('falls back to prefecture center without coordinates', () => {
    expect(fareTier(TOKYO_STATION, spot('x', { lat: null, lng: null }))).toBe('LOW')
  })
  it('builds place-id links when available', () => {
    expect(googleMapsUrl(spot('a', { placeId: 'ChIJ123' }))).toContain('query_place_id=ChIJ123')
  })
})

describe('roulette', () => {
  it('filters by visited/favorites/vibe/time', () => {
    const spots = [spot('1', { visited: true }), spot('2', { favorite: true }), spot('3', { vibe: 'Cafes & Sweets' })]
    expect(eligibleSpots(spots, DEFAULT_FILTERS, TOKYO_STATION).map((s) => s.id)).toEqual(['2', '3'])
    expect(eligibleSpots(spots, { ...DEFAULT_FILTERS, favoritesOnly: true }, TOKYO_STATION).map((s) => s.id)).toEqual(['2'])
    expect(eligibleSpots(spots, { ...DEFAULT_FILTERS, vibe: 'Cafes & Sweets' }, TOKYO_STATION)).toHaveLength(1)
    expect(eligibleSpots(spots, { ...DEFAULT_FILTERS, maxMinutes: 30 }, { lat: 34.7, lng: 135.5 })).toHaveLength(0)
  })

  it('never repeats until the whole pool has been seen', () => {
    const pool = ['a', 'b', 'c', 'd'].map((id) => spot(id))
    let recent: string[] = []
    let current: string | null = null
    const seen: string[] = []
    for (let i = 0; i < 4; i++) {
      const r: SpinResult = pickWinner(pool, recent, current)!
      seen.push(r.winner.id)
      recent = r.recentWinnerIds
      current = r.winner.id
    }
    expect(new Set(seen).size).toBe(4)
    // 5th spin is allowed to repeat, but never the current winner
    expect(pickWinner(pool, recent, current)!.winner.id).not.toBe(current)
  })

  it('handles one-spot and empty pools', () => {
    expect(pickWinner([spot('solo')], [], 'solo')!.winner.id).toBe('solo')
    expect(pickWinner([], [], null)).toBeNull()
  })
})

describe('api client', () => {
  it('sends bearer + app check and surfaces validation messages', async () => {
    const fetchImpl = vi.fn(async () =>
      new Response(JSON.stringify({ detail: [{ msg: 'Value error, "Kamakura" is in Kanagawa, not Tokyo' }] }), { status: 422 }),
    )
    const api = createApiClient({
      baseUrl: 'https://api.test', getIdToken: async () => 'tok', getAppCheckToken: async () => 'ac', fetchImpl,
    })
    await expect(api.createSpot({ name: 'x', city: 'Kamakura', prefecture: 'Tokyo', vibe: 'Food & Ramen' }))
      .rejects.toEqual(new ApiError(422, '"Kamakura" is in Kanagawa, not Tokyo'))
    const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit]
    expect(url).toBe('https://api.test/api/spots')
    expect((init.headers as Record<string, string>).Authorization).toBe('Bearer tok')
    expect((init.headers as Record<string, string>)['X-Firebase-AppCheck']).toBe('ac')
  })

  it('refuses to call without a token', async () => {
    const api = createApiClient({ baseUrl: '', getIdToken: async () => null, fetchImpl: vi.fn() })
    await expect(api.listSpots()).rejects.toMatchObject({ status: 401 })
  })
})
