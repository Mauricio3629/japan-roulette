import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useCallback, useEffect, useRef, useState } from 'react'
import { ApiError } from '../core/api'
import { chunk, createPendingDelete, setSelected } from '../core/selection'
import type { DiscoverInput, ManualSpotInput, Spot, UserSettings } from '../core/types'
import { api } from '../lib/api'

const spotsKey = (uid: string) => ['spots', uid] as const
const settingsKey = (uid: string) => ['settings', uid] as const

export const DEFAULT_SETTINGS: UserSettings = {
  customStations: [],
  activeStationId: 'tokyo-station',
  recentAreas: [],
  recentWinnerIds: [],
}

export function useSpots(uid: string | undefined) {
  return useQuery({
    queryKey: spotsKey(uid ?? ''),
    queryFn: api.listSpots,
    enabled: !!uid,
  })
}

export function useSpotMutations(uid: string) {
  const qc = useQueryClient()
  const key = spotsKey(uid)
  const setSpots = (fn: (old: Spot[]) => Spot[]) => qc.setQueryData<Spot[]>(key, (old) => fn(old ?? []))

  const update = useMutation({
    mutationFn: ({ id, changes }: { id: string; changes: Partial<Pick<Spot, 'favorite' | 'visited' | 'note'>> }) =>
      api.updateSpot(id, changes),
    // Optimistic: the star/check flips instantly, and rolls back if the API says no.
    onMutate: async ({ id, changes }) => {
      await qc.cancelQueries({ queryKey: key })
      const prev = qc.getQueryData<Spot[]>(key)
      setSpots((old) => old.map((s) => (s.id === id ? { ...s, ...changes } : s)))
      return { prev }
    },
    onError: (_e, _v, ctx) => ctx?.prev && qc.setQueryData(key, ctx.prev),
    onSuccess: (saved) => setSpots((old) => old.map((s) => (s.id === saved.id ? saved : s))),
  })

  const remove = useMutation({
    mutationFn: (id: string) => api.deleteSpot(id),
    onMutate: async (id) => {
      await qc.cancelQueries({ queryKey: key })
      const prev = qc.getQueryData<Spot[]>(key)
      setSpots((old) => old.filter((s) => s.id !== id))
      return { prev }
    },
    onError: (_e, _v, ctx) => ctx?.prev && qc.setQueryData(key, ctx.prev),
  })

  const create = useMutation({
    mutationFn: (input: ManualSpotInput) => api.createSpot(input),
    onSuccess: (spot) => setSpots((old) => [spot, ...old]),
  })

  const discover = useMutation({
    mutationFn: (input: DiscoverInput) => api.discover(input),
    onSuccess: (res) => setSpots((old) => [...res.added, ...old]),
  })

  return { update, remove, create, discover }
}

export const UNDO_WINDOW_MS = 5000

/**
 * Select & delete with Undo. Spots are hidden right away, but the request is only sent
 * after UNDO_WINDOW_MS. Undo just un-hides them: nothing ever reached the server.
 */
export function useBulkDelete(uid: string, onError: (msg: string) => void) {
  const qc = useQueryClient()
  const [hidden, setHidden] = useState<ReadonlySet<string>>(() => new Set())
  const [waiting, setWaiting] = useState<{ batch: number; count: number } | null>(null)

  // Latest values for the commit callback, which outlives renders.
  const latest = useRef({ uid, qc, onError })
  latest.current = { uid, qc, onError }

  const [queue] = useState(() =>
    createPendingDelete({
      delayMs: UNDO_WINDOW_MS,
      commit: async (ids) => {
        setWaiting(null)
        const { uid, qc, onError } = latest.current
        const key = spotsKey(uid)
        try {
          for (const part of chunk(ids)) await api.bulkDeleteSpots(part)
          const gone = new Set(ids)
          qc.setQueryData<Spot[]>(key, (old) => (old ?? []).filter((s) => !gone.has(s.id)))
        } catch (e) {
          // Some chunks may have gone through: ask the server what is really left.
          onError(e instanceof ApiError ? e.message : 'Could not delete those spots.')
          await qc.invalidateQueries({ queryKey: key })
        } finally {
          setHidden((h) => setSelected(h, ids, false))
        }
      },
    }),
  )

  // Leaving the page or the app: send what's waiting instead of silently dropping it.
  useEffect(() => {
    const onHide = () => queue.flush()
    window.addEventListener('pagehide', onHide)
    return () => {
      window.removeEventListener('pagehide', onHide)
      queue.flush()
    }
  }, [queue])

  const schedule = useCallback(
    (ids: string[]) => {
      if (ids.length === 0) return
      queue.schedule(ids)
      setHidden((h) => setSelected(h, ids, true))
      setWaiting((w) => ({ batch: (w?.batch ?? 0) + 1, count: ids.length }))
    },
    [queue],
  )

  const undo = useCallback(() => {
    const ids = queue.undo()
    setWaiting(null)
    if (ids) setHidden((h) => setSelected(h, ids, false))
  }, [queue])

  return { hidden, waiting, schedule, undo }
}

export function useSettings(uid: string | undefined) {
  return useQuery({
    queryKey: settingsKey(uid ?? ''),
    queryFn: api.getSettings,
    enabled: !!uid,
    placeholderData: DEFAULT_SETTINGS,
  })
}

/** Applies settings locally right away and saves to the API debounced (fewer writes). */
export function useUpdateSettings(uid: string) {
  const qc = useQueryClient()
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const save = useMutation({ mutationFn: (s: UserSettings) => api.putSettings(s) })

  useEffect(() => () => clearTimeout(timer.current), [])

  return (patch: Partial<UserSettings>) => {
    const current = qc.getQueryData<UserSettings>(settingsKey(uid)) ?? DEFAULT_SETTINGS
    const next = { ...current, ...patch }
    qc.setQueryData(settingsKey(uid), next)
    clearTimeout(timer.current)
    timer.current = setTimeout(() => save.mutate(next), 400)
  }
}

/** One-shot copy of data saved by the old single-file app, per account. */
export function useLegacyMigration(uid: string | undefined, onImported: (n: number) => void) {
  const qc = useQueryClient()
  useEffect(() => {
    if (!uid) return
    const flag = `jr_legacy_migrated_${uid}`
    try {
      if (localStorage.getItem(flag)) return
    } catch {
      return
    }
    api
      .migrateLegacy()
      .then((r) => {
        try {
          localStorage.setItem(flag, '1')
        } catch {
          /* storage unavailable: we'll just try again next time (import is idempotent) */
        }
        if (r.imported > 0) {
          onImported(r.imported)
          qc.invalidateQueries({ queryKey: spotsKey(uid) })
        }
      })
      .catch(() => {})
  }, [uid, qc, onImported])
}

export function usePhotoUrl(photoName: string | undefined, enabled = true) {
  return useQuery({
    queryKey: ['photo', photoName],
    queryFn: () => api.resolvePhoto(photoName!).then((r) => r.photoUri),
    enabled: !!photoName && enabled,
    staleTime: 25 * 60_000,
    gcTime: 30 * 60_000,
    retry: 1,
  })
}
