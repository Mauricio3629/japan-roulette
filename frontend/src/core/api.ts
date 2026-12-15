import type { DiscoverInput, DiscoverResult, ManualSpotInput, Spot, UserSettings } from './types'

export class ApiError extends Error {
  constructor(
    public readonly status: number,
    message: string,
  ) {
    super(message)
    this.name = 'ApiError'
  }
}

export interface ApiClientOptions {
  baseUrl: string
  /** Returns a fresh Firebase ID token (or null if signed out). */
  getIdToken: () => Promise<string | null>
  /** Optional App Check token provider. */
  getAppCheckToken?: () => Promise<string | null>
  fetchImpl?: typeof fetch
}

function detailToMessage(detail: unknown, fallback: string): string {
  if (typeof detail === 'string') return detail
  if (Array.isArray(detail) && detail.length > 0) {
    const first = detail[0] as { msg?: string }
    if (first?.msg) return first.msg.replace(/^Value error, /, '')
  }
  return fallback
}

/** Platform-agnostic client: works in the browser and in React Native (fetch is global in both). */
export function createApiClient(opts: ApiClientOptions) {
  const doFetch = opts.fetchImpl ?? ((...args: Parameters<typeof fetch>) => fetch(...args))

  async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
    const token = await opts.getIdToken()
    if (!token) throw new ApiError(401, 'Not signed in')
    const headers: Record<string, string> = { Authorization: `Bearer ${token}` }
    if (body !== undefined) headers['Content-Type'] = 'application/json'
    const appCheck = await opts.getAppCheckToken?.()
    if (appCheck) headers['X-Firebase-AppCheck'] = appCheck

    let res: Response
    try {
      res = await doFetch(`${opts.baseUrl}${path}`, {
        method,
        headers,
        body: body === undefined ? undefined : JSON.stringify(body),
      })
    } catch {
      throw new ApiError(0, 'Network error, check your connection')
    }
    if (res.status === 204) return undefined as T
    const data = await res.json().catch(() => ({}))
    if (!res.ok) {
      const fallback = res.status === 429 ? 'Too many requests, slow down a bit' : `Request failed (${res.status})`
      throw new ApiError(res.status, detailToMessage((data as { detail?: unknown }).detail, fallback))
    }
    return data as T
  }

  return {
    listSpots: () => request<Spot[]>('GET', '/api/spots'),
    createSpot: (input: ManualSpotInput) => request<Spot>('POST', '/api/spots', input),
    discover: (input: DiscoverInput) => request<DiscoverResult>('POST', '/api/spots/discover', input),
    updateSpot: (id: string, changes: Partial<Pick<Spot, 'favorite' | 'visited' | 'note'>>) =>
      request<Spot>('PATCH', `/api/spots/${encodeURIComponent(id)}`, changes),
    deleteSpot: (id: string) => request<void>('DELETE', `/api/spots/${encodeURIComponent(id)}`),
    /** Max 200 IDs per call (see BULK_DELETE_MAX); IDs that aren't yours come back in notFound. */
    bulkDeleteSpots: (ids: string[]) =>
      request<{ deleted: number; notFound: string[] }>('POST', '/api/spots/bulk-delete', { ids }),
    migrateLegacy: () =>
      request<{ found: boolean; imported: number; skipped: number }>('POST', '/api/spots/migrate-legacy'),
    getSettings: () => request<UserSettings>('GET', '/api/me/settings'),
    putSettings: (s: UserSettings) => request<UserSettings>('PUT', '/api/me/settings', s),
    resolvePhoto: (name: string, width = 900) =>
      request<{ photoUri: string }>(
        'GET',
        `/api/photos/resolve?name=${encodeURIComponent(name)}&width=${width}`,
      ),
  }
}

export type ApiClient = ReturnType<typeof createApiClient>
