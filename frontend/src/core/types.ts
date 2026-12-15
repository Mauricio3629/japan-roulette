// Shapes mirror the FastAPI schemas (camelCase on the wire).

export const VIBES = [
  'Food & Ramen',
  'Cafes & Sweets',
  'Parks & Nature',
  'Temples & Shrines',
  'Shopping & Retro',
  'Scenic & Views',
] as const
export type Vibe = (typeof VIBES)[number]

export const VIBE_EMOJI: Record<Vibe, string> = {
  'Food & Ramen': '🍜',
  'Cafes & Sweets': '🍵',
  'Parks & Nature': '🌿',
  'Temples & Shrines': '⛩️',
  'Shopping & Retro': '🛍️',
  'Scenic & Views': '🗻',
}

export interface Spot {
  id: string
  placeId: string
  name: string
  city: string
  prefecture: string
  vibe: Vibe
  description: string
  /** Personal note (registered users only) */
  note: string
  lat: number | null
  lng: number | null
  rating: number | null
  reviewCount: number
  photoNames: string[]
  favorite: boolean
  visited: boolean
  /** "Not for me": never comes up in the roulette (allergies, not interested...). */
  excluded: boolean
  source: 'places' | 'manual' | 'import'
  createdAt: string | null
  updatedAt: string | null
}

/** Yes/no flags the user can flip on a spot. */
export type SpotFlag = 'favorite' | 'visited' | 'excluded'

export interface ManualSpotInput {
  name: string
  city: string
  prefecture: string
  vibe: Vibe
  description?: string
}

export interface DiscoverInput {
  prefecture: string
  area?: string
  category: Vibe | 'ALL'
  count: 3 | 5 | 8 | 10
}

export interface DiscoverResult {
  added: Spot[]
  searchedAreas: string[]
  exhausted: boolean
}

export interface Station {
  id: string
  name: string
  jp: string
  prefecture: string
  lat: number
  lng: number
}

export interface RecentArea {
  city: string
  prefecture: string
}

export interface UserSettings {
  customStations: Station[]
  activeStationId: string
  recentAreas: RecentArea[]
  recentWinnerIds: string[]
}

export interface Prefecture {
  name: string
  jp: string
  region: string
  lat: number
  lng: number
}


export interface LatLng {
  lat: number
  lng: number
}
