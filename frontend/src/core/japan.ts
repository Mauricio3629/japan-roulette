import data from '@shared/japan-data.json'
import type { Prefecture, Station } from './types'

export const PREFECTURES: Prefecture[] = data.prefectures
export const BUILTIN_STATIONS: Station[] = data.stations
export const CITY_SUGGESTIONS: string[] = data.citySuggestions
export const REGIONS = [
  'Hokkaido & Tohoku',
  'Kanto',
  'Chubu',
  'Kansai',
  'Chugoku & Shikoku',
  'Kyushu & Okinawa',
] as const

const CITY_TO_PREF: Record<string, string> = data.cityToPrefecture
const TOKYO = PREFECTURES.find((p) => p.name === 'Tokyo')!

export function getPrefecture(name: string): Prefecture {
  return PREFECTURES.find((p) => p.name === name) ?? TOKYO
}

function normalizeCityKey(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/\(.*?\)/g, '')
    .replace(/[-_\s]+/g, '')
    .replace(/(ward|city|town|village|prefecture|shi|ku|machi|cho|son)$/g, '')
    .trim()
}

/** Same algorithm as backend app/domain/japan.py — keep them in sync. */
export function detectPrefecture(cityRaw: string | null | undefined): string | null {
  if (!cityRaw) return null
  const trimmed = cityRaw.trim()
  const lower = trimmed.toLowerCase()
  for (const c of [trimmed, lower]) if (CITY_TO_PREF[c]) return CITY_TO_PREF[c]
  const paren = trimmed.match(/\(([^)]+)\)/)
  const inside = paren?.[1]?.trim().toLowerCase()
  if (inside && CITY_TO_PREF[inside]) return CITY_TO_PREF[inside]
  const norm = normalizeCityKey(trimmed)
  if (norm && CITY_TO_PREF[norm]) return CITY_TO_PREF[norm]
  for (const token of lower.split(/[\s,\-/()]+/)) {
    const t = token.replace(/(ku|shi)$/g, '')
    if (t.length >= 3 && CITY_TO_PREF[t]) return CITY_TO_PREF[t]
  }
  return null
}

export function validateCityPrefecture(
  city: string,
  prefecture: string,
): { valid: true } | { valid: false; expected: string; message: string } {
  const detected = detectPrefecture(city)
  if (detected && prefecture && detected !== prefecture) {
    return {
      valid: false,
      expected: detected,
      message: `"${city.trim()}" is in ${detected}, not ${prefecture}.`,
    }
  }
  return { valid: true }
}
