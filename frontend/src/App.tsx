import { useCallback, useMemo, useState } from 'react'
import { AccountModal } from './components/AccountModal'
import { SpotDetailsModal } from './components/SpotDetailsModal'
import { useToast } from './components/Toast'
import { UndoBar } from './components/UndoBar'
import { ApiError } from './core/api'
import type { Spot, SpotFlag } from './core/types'
import { useAuth } from './hooks/useAuth'
import {
  DEFAULT_SETTINGS,
  UNDO_WINDOW_MS,
  useBulkDelete,
  useLegacyMigration,
  useSettings,
  useSpotMutations,
  useSpots,
  useUpdateSettings,
} from './hooks/useData'
import { useOrigin } from './hooks/useOrigin'
import { ListView } from './views/ListView'
import { PrefecturesView } from './views/PrefecturesView'
import { RouletteView } from './views/RouletteView'

type Tab = 'roulette' | 'list' | 'prefectures'

/** Without a session every API call would fail, so show one clear message instead of a half-working UI. */
function SessionError() {
  return (
    <div role="alert" className="space-y-3 rounded-3xl border border-rose-200 bg-rose-50 p-6 text-center">
      <p className="text-sm font-extrabold text-rose-800">We couldn't start your session</p>
      <p className="mx-auto max-w-md text-xs text-rose-700">
        This usually means a connection problem or a sign-in setting in Firebase. Your saved spots are safe.
      </p>
      <button
        type="button"
        onClick={() => window.location.reload()}
        className="rounded-2xl bg-rose-600 px-4 py-2.5 text-xs font-extrabold text-white hover:bg-rose-700"
      >
        Try again
      </button>
    </div>
  )
}

export default function App() {
  const { user, ready, failed } = useAuth()
  const uid = user?.uid ?? ''
  const toast = useToast()

  const [tab, setTab] = useState<Tab>('roulette')
  const [accountOpen, setAccountOpen] = useState(false)
  const [detailsId, setDetailsId] = useState<string | null>(null)
  const [presetPref, setPresetPref] = useState('')

  const spotsQ = useSpots(uid || undefined)
  const settingsQ = useSettings(uid || undefined)
  const bulkDelete = useBulkDelete(
    uid,
    useCallback((msg: string) => toast(msg, 'error'), [toast]),
  )
  // Spots waiting to be deleted are hidden everywhere (list, roulette, counters) during the Undo window.
  const spots = useMemo(
    () => (spotsQ.data ?? []).filter((s) => !bulkDelete.hidden.has(s.id)),
    [spotsQ.data, bulkDelete.hidden],
  )
  const settings = settingsQ.data ?? DEFAULT_SETTINGS
  const mutations = useSpotMutations(uid)
  const updateSettings = useUpdateSettings(uid)
  const { origin, allStations, requestGps, stopGps } = useOrigin(settings)

  useLegacyMigration(
    uid || undefined,
    useCallback((n: number) => toast(`Brought over ${n} spot${n === 1 ? '' : 's'} from the old version!`, 'success'), [toast]),
  )

  const onToggle = useCallback(
    (spot: Spot, field: SpotFlag) =>
      mutations.update.mutate(
        { id: spot.id, changes: { [field]: !spot[field] } },
        {
          onSuccess: () => {
            if (field === 'excluded' && !spot.excluded) toast(`🚫 ${spot.name} won't come up in the roulette anymore.`, 'success')
          },
          onError: (e) => toast(e instanceof ApiError ? e.message : 'Could not save that change.', 'error'),
        },
      ),
    [mutations.update, toast],
  )

  const onSaveNote = useCallback(
    (spot: Spot, note: string) =>
      mutations.update.mutate(
        { id: spot.id, changes: { note } },
        {
          onSuccess: () => toast(note ? 'Note saved.' : 'Note deleted.', 'success'),
          onError: (e) => toast(e instanceof ApiError ? e.message : 'Could not save your note.', 'error'),
        },
      ),
    [mutations.update, toast],
  )

  const detailsSpot = spots.find((s) => s.id === detailsId) ?? null
  const signedIn = !!user && !user.isAnonymous

  const TABS: [Tab, string][] = [
    ['roulette', '🎰 Roulette'],
    ['list', `📋 My List (${spots.length})`],
    ['prefectures', '🗾 Prefectures'],
  ]

  return (
    <div className="flex min-h-screen flex-col">
      <header className="sticky top-0 z-30 border-b border-stone-200/80 bg-white/90 backdrop-blur-md">
        <div className="mx-auto flex max-w-3xl flex-col gap-2.5 px-3 py-2.5 sm:flex-row sm:items-center sm:justify-between sm:px-6 sm:py-3">
          <div className="flex min-w-0 items-center justify-between gap-2">
            <div className="flex min-w-0 items-center gap-2.5">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-rose-500 to-rose-600 text-base font-black text-white shadow-sm">旅</div>
              <div className="min-w-0">
                <h1 className="truncate text-sm leading-tight font-extrabold tracking-tight text-zinc-900 sm:text-base">Japan Day-Trip Roulette</h1>
                <p className="truncate text-[11px] font-medium text-zinc-500">
                  {spots.length} saved spot{spots.length === 1 ? '' : 's'} · {signedIn ? `Synced · ${user.email?.split('@')[0]}` : 'Guest'}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setAccountOpen(true)}
              className="flex shrink-0 items-center gap-1.5 rounded-xl border border-stone-200/80 bg-stone-100 px-2.5 py-1.5 text-[11px] font-bold text-zinc-700 transition hover:bg-stone-200"
            >
              <span className={`h-2 w-2 rounded-full ${signedIn ? 'bg-emerald-500' : 'bg-amber-400'}`} />
              {signedIn ? user.email?.split('@')[0] : 'Save Account'}
            </button>
          </div>
          <nav className="grid w-full shrink-0 grid-cols-3 items-center gap-1 rounded-2xl border border-stone-200/70 bg-stone-100 p-1 sm:flex sm:w-auto">
            {TABS.map(([t, label]) => (
              <button
                key={t}
                type="button"
                aria-current={tab === t ? 'page' : undefined}
                onClick={() => setTab(t)}
                className={`rounded-xl px-2 py-1.5 text-center text-[11px] font-bold whitespace-nowrap transition sm:px-3 sm:text-xs ${tab === t ? 'bg-white text-zinc-900 shadow-xs' : 'text-zinc-600 hover:text-zinc-900'}`}
              >
                {label}
              </button>
            ))}
          </nav>
        </div>
      </header>

      <main className="mx-auto w-full max-w-3xl flex-1 space-y-4 px-3 py-4 sm:px-6 sm:py-6">
        {spotsQ.isError && (
          <div className="flex items-center justify-between gap-2 rounded-2xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-semibold text-rose-700">
            <span>Could not load your list. {spotsQ.error instanceof ApiError ? spotsQ.error.message : ''}</span>
            <button type="button" onClick={() => spotsQ.refetch()} className="font-extrabold underline">
              Retry
            </button>
          </div>
        )}
        {failed && !user ? (
          <SessionError />
        ) : !ready || (spotsQ.isLoading && !!uid) ? (
          <div className="space-y-4">
            {[0, 1, 2].map((i) => (
              <div key={i} className="h-36 animate-pulse rounded-3xl bg-stone-200/60" />
            ))}
          </div>
        ) : tab === 'roulette' ? (
          <RouletteView
            spots={spots}
            origin={origin}
            allStations={allStations}
            settings={settings}
            updateSettings={updateSettings}
            requestGps={requestGps}
            stopGps={stopGps}
            onToggle={onToggle}
            goToList={() => setTab('list')}
          />
        ) : tab === 'list' ? (
          <ListView
            key={presetPref}
            spots={spots}
            origin={origin.coords}
            mutations={mutations}
            settings={settings}
            updateSettings={updateSettings}
            presetPrefecture={presetPref}
            onToggle={onToggle}
            onOpenDetails={setDetailsId}
            onBulkDelete={bulkDelete.schedule}
          />
        ) : (
          <PrefecturesView
            spots={spots}
            onAdd={(p) => {
              setPresetPref(p)
              setTab('list')
            }}
          />
        )}
      </main>

      <UndoBar waiting={bulkDelete.waiting} durationMs={UNDO_WINDOW_MS} onUndo={bulkDelete.undo} />
      <AccountModal open={accountOpen} onClose={() => setAccountOpen(false)} user={user} guestSpotCount={user?.isAnonymous ? spots.length : 0} />
      <SpotDetailsModal
        spot={detailsSpot}
        origin={origin.coords}
        onClose={() => setDetailsId(null)}
        onToggle={onToggle}
        isGuest={!signedIn}
        savingNote={mutations.update.isPending}
        onSaveNote={onSaveNote}
        onCreateAccount={() => {
          setDetailsId(null)
          setAccountOpen(true)
        }}
      />
    </div>
  )
}
