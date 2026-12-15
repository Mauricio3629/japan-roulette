import { useMemo, useRef, useState } from 'react'
import { estimateFareYen, estimateTravelMinutes, formatYen, googleMapsUrl, parseBudgetYen } from '../core/geo'
import { getPrefecture, PREFECTURES } from '../core/japan'
import { DEFAULT_FILTERS, eligibleSpots, pickWinner, type RouletteFilters } from '../core/roulette'
import { VIBE_EMOJI, VIBES, type Spot, type SpotFlag, type Station, type UserSettings } from '../core/types'
import { NotForMeButton } from '../components/NotForMeButton'
import { SpotPhotos } from '../components/SpotPhotos'
import { useToast } from '../components/Toast'
import { Card, Eyebrow, Field, inputCls } from '../components/ui'
import type { Origin } from '../hooks/useOrigin'

interface Props {
  spots: Spot[]
  origin: Origin
  allStations: Station[]
  settings: UserSettings
  updateSettings: (patch: Partial<UserSettings>) => void
  requestGps: () => Promise<boolean>
  stopGps: () => void
  onToggle: (spot: Spot, field: SpotFlag) => void
  goToList: () => void
}

export function RouletteView(props: Props) {
  const { spots, origin, settings, updateSettings, onToggle } = props
  const toast = useToast()
  const [filters, setFilters] = useState<RouletteFilters>(DEFAULT_FILTERS)
  // What the user typed in the budget box. Only valid numbers reach `filters`.
  const [budgetText, setBudgetText] = useState('')
  const budget = parseBudgetYen(budgetText)
  const budgetError = 'error' in budget ? budget.error : null
  const [showExtra, setShowExtra] = useState(false)
  const [winnerId, setWinnerId] = useState<string | null>(null)
  const [preview, setPreview] = useState<Spot | null>(null)
  const [spinning, setSpinning] = useState(false)
  const timer = useRef<ReturnType<typeof setInterval> | undefined>(undefined)

  const pool = useMemo(() => eligibleSpots(spots, filters, origin.coords), [spots, filters, origin.coords])
  const winner = spots.find((s) => s.id === winnerId) ?? null
  const excludedCount = useMemo(() => spots.filter((s) => s.excluded).length, [spots])
  const prefCounts = useMemo(() => {
    const m = new Map<string, number>()
    spots.forEach((s) => m.set(s.prefecture, (m.get(s.prefecture) ?? 0) + 1))
    return [...m.entries()].sort(([a], [b]) => a.localeCompare(b))
  }, [spots])

  const set = <K extends keyof RouletteFilters>(k: K, v: RouletteFilters[K]) => setFilters((f) => ({ ...f, [k]: v }))

  function spin() {
    if (spinning) return
    if (spots.length === 0) return
    const result = pickWinner(pool, settings.recentWinnerIds, winnerId)
    if (!result) {
      toast(
        spots.every((s) => s.excluded)
          ? 'Every saved spot is marked 🚫 Not for me. Undo one in My List to spin again.'
          : 'No spots match your current filters. Try resetting them!',
        'error',
      )
      return
    }
    setSpinning(true)
    let ticks = 0
    timer.current = setInterval(() => {
      setPreview(pool[ticks % pool.length] ?? null)
      ticks++
      if (ticks >= 14) {
        clearInterval(timer.current)
        setPreview(null)
        setSpinning(false)
        setWinnerId(result.winner.id)
        setShowExtra(false)
        updateSettings({ recentWinnerIds: result.recentWinnerIds })
      }
    }, 70)
  }

  return (
    <section className="space-y-4">
      <OriginCard {...props} />

      <Card>
        <div className="flex items-center justify-between gap-2">
          <span className="text-[11px] font-extrabold tracking-wider text-zinc-500 uppercase">
            Filter Pool ({pool.length} Eligible Spot{pool.length === 1 ? '' : 's'})
            {excludedCount > 0 && (
              <span className="ml-1.5 font-bold tracking-normal text-rose-500 normal-case">· 🚫 {excludedCount} not for me</span>
            )}
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              aria-expanded={showExtra}
              onClick={() => setShowExtra((v) => !v)}
              className="flex items-center gap-1 rounded-xl bg-stone-100 px-2.5 py-1 text-[11px] font-bold text-zinc-700 hover:bg-stone-200"
            >
              ⚙️ Budget & Distance <span className="text-[9px]">{showExtra ? '▲' : '▼'}</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setFilters(DEFAULT_FILTERS)
                setBudgetText('')
              }}
              className="text-[11px] font-bold text-rose-600 hover:text-rose-700"
            >
              Reset
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
          <Field label="Prefecture" htmlFor="f-pref">
            <select id="f-pref" className={inputCls} value={filters.prefecture} onChange={(e) => set('prefecture', e.target.value)}>
              <option value="ALL">All Saved Prefectures ({prefCounts.length})</option>
              {prefCounts.map(([p, n]) => (
                <option key={p} value={p}>
                  {p} ({n})
                </option>
              ))}
            </select>
          </Field>
          <Field label="Vibe / Category" htmlFor="f-vibe">
            <select id="f-vibe" className={inputCls} value={filters.vibe} onChange={(e) => set('vibe', e.target.value as RouletteFilters['vibe'])}>
              <option value="ALL">All Vibes</option>
              {VIBES.map((v) => (
                <option key={v} value={v}>
                  {VIBE_EMOJI[v]} {v}
                </option>
              ))}
            </select>
          </Field>
        </div>

        {showExtra && (
          <div className="grid grid-cols-1 gap-2.5 border-t border-stone-100 pt-1 sm:grid-cols-2">
            <Field label="Max Travel Time" htmlFor="f-dist">
              <select
                id="f-dist"
                className={inputCls}
                value={String(filters.maxMinutes)}
                onChange={(e) => set('maxMinutes', e.target.value === 'ALL' ? 'ALL' : Number(e.target.value))}
              >
                <option value="ALL">Any Distance</option>
                <option value="30">Within 30 min</option>
                <option value="60">Within 1 hour</option>
                <option value="120">Within 2 hours</option>
                <option value="180">Within 3 hours</option>
              </select>
            </Field>
            <Field label="Max One-Way Fare (¥, estimated)" htmlFor="f-fare">
              <div className="relative">
                <span className="pointer-events-none absolute top-1/2 left-3.5 -translate-y-1/2 text-sm font-bold text-zinc-400">¥</span>
                <input
                  id="f-fare"
                  type="text"
                  inputMode="numeric"
                  autoComplete="off"
                  maxLength={9}
                  placeholder="Any fare (e.g. 1000)"
                  value={budgetText}
                  aria-invalid={!!budgetError}
                  aria-describedby="f-fare-help"
                  onChange={(e) => {
                    const text = e.target.value
                    setBudgetText(text)
                    const parsed = parseBudgetYen(text)
                    // An invalid value keeps the last valid filter instead of wiping the pool.
                    if ('value' in parsed) set('maxFareYen', parsed.value)
                  }}
                  className={`${inputCls} pl-8 ${budgetError ? 'border-rose-400 focus:border-rose-500' : ''}`}
                />
              </div>
              <p id="f-fare-help" className={`mt-1 text-[11px] ${budgetError ? 'font-semibold text-rose-600' : 'text-zinc-400'}`}>
                {budgetError ?? (filters.maxFareYen != null ? `Spots up to ${formatYen(filters.maxFareYen)} one way` : 'Leave empty for any fare')}
              </p>
            </Field>
          </div>
        )}

        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 pt-0.5">
          <label className="inline-flex cursor-pointer items-center gap-2 select-none">
            <input type="checkbox" checked={filters.excludeVisited} onChange={(e) => set('excludeVisited', e.target.checked)} className="h-4 w-4 accent-rose-600" />
            <span className="text-xs font-semibold text-zinc-700">Exclude spots already marked as Visited</span>
          </label>
          <label className="inline-flex cursor-pointer items-center gap-2 select-none">
            <input type="checkbox" checked={filters.favoritesOnly} onChange={(e) => set('favoritesOnly', e.target.checked)} className="h-4 w-4 accent-amber-500" />
            <span className="text-xs font-semibold text-zinc-700">★ Favorites only</span>
          </label>
        </div>
      </Card>

      <Card className="sm:p-6">
        <div
          aria-live="polite"
          className="flex min-h-[190px] flex-col items-center justify-center rounded-3xl border border-rose-100 bg-gradient-to-b from-rose-50/80 via-stone-50 to-stone-50 p-5 text-center sm:p-7"
        >
          {spots.length === 0 ? (
            <div className="animate-pop-in space-y-3">
              <span className="inline-flex rounded-full bg-amber-100 px-3 py-1 text-[11px] font-extrabold text-amber-800">📋 Your list is empty</span>
              <h3 className="text-xl font-black text-zinc-900 sm:text-2xl">Add destinations first!</h3>
              <p className="mx-auto max-w-sm text-xs text-zinc-500">Open My List to search top-rated places in any Japanese city or ward.</p>
              <button type="button" onClick={props.goToList} className="rounded-2xl bg-zinc-900 px-4 py-2.5 text-xs font-extrabold text-white">
                Go to 📋 My List
              </button>
            </div>
          ) : preview ? (
            <div className="space-y-1.5">
              <span className="text-[11px] font-extrabold tracking-wider text-rose-600 uppercase">
                {preview.prefecture} · {preview.city}
              </span>
              <h3 className="text-xl font-black text-zinc-900 sm:text-2xl">{preview.name}</h3>
              <p className="text-xs text-zinc-500">{preview.vibe}</p>
            </div>
          ) : winner ? (
            <WinnerCard spot={winner} origin={origin} onToggle={onToggle} />
          ) : (
            <>
              <span className="mb-3 inline-flex rounded-full border border-stone-200/80 bg-white px-3 py-1 text-[11px] font-bold text-zinc-700 shadow-2xs">🎲 Ready to spin</span>
              <h3 className="mb-1.5 text-2xl font-black tracking-tight text-zinc-900 sm:text-3xl">Where to next?</h3>
              <p className="mx-auto max-w-md text-xs text-zinc-500 sm:text-sm">Spin to pick your next zero-repeat adventure.</p>
            </>
          )}
        </div>

        <button
          type="button"
          onClick={spin}
          disabled={spinning || spots.length === 0}
          className="flex w-full items-center justify-center gap-2.5 rounded-2xl bg-gradient-to-r from-rose-500 to-rose-600 px-6 py-4 text-base font-extrabold text-white shadow-md shadow-rose-500/20 transition hover:from-rose-600 hover:to-rose-700 active:scale-[0.99] disabled:opacity-60 sm:text-lg"
        >
          🎰 {spinning ? 'Spinning...' : winner ? 'Spin Again' : 'Spin the Roulette'}
        </button>
      </Card>
    </section>
  )
}

function WinnerCard({ spot, origin, onToggle }: { spot: Spot; origin: Origin; onToggle: Props['onToggle'] }) {
  return (
    <div className="animate-pop-in w-full space-y-3 text-left">
      <SpotPhotos spot={spot} />
      <div className="flex items-start justify-between gap-2">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="rounded-full bg-rose-600 px-2.5 py-0.5 text-[10px] font-extrabold tracking-wider text-white uppercase">🎉 Destination Picked</span>
            <span className="rounded-full border border-stone-200 bg-white px-2.5 py-0.5 text-[11px] font-bold text-zinc-700">{spot.prefecture}</span>
            {spot.rating != null && (
              <span className="rounded-full bg-emerald-100 px-2.5 py-0.5 text-[11px] font-extrabold text-emerald-800">★ {spot.rating}</span>
            )}
          </div>
          <h3 className="text-xl leading-tight font-black text-zinc-900 sm:text-2xl">{spot.name}</h3>
          <p className="text-xs font-semibold text-zinc-500">
            {spot.city} · {spot.vibe} · ~{estimateTravelMinutes(origin.coords, spot)} min · ~{formatYen(estimateFareYen(origin.coords, spot))}
          </p>
        </div>
        <button
          type="button"
          aria-label={spot.favorite ? 'Remove favorite' : 'Add favorite'}
          onClick={() => onToggle(spot, 'favorite')}
          className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl border border-stone-200 bg-white text-lg transition hover:border-amber-400"
        >
          {spot.favorite ? '★' : '☆'}
        </button>
      </div>
      <p className="text-xs leading-relaxed text-zinc-600 sm:text-sm">{spot.description}</p>
      {spot.note && (
        <p className="rounded-2xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs leading-relaxed whitespace-pre-line text-amber-900">
          📝 <b>Your note:</b> {spot.note}
        </p>
      )}
      <div className="flex flex-wrap items-center gap-2 pt-1">
        <a
          href={googleMapsUrl(spot)}
          target="_blank"
          rel="noopener noreferrer"
          className="min-w-[140px] flex-1 rounded-2xl bg-zinc-900 px-3.5 py-2.5 text-center text-xs font-extrabold text-white hover:bg-zinc-800"
        >
          🗺️ Google Maps
        </a>
        <button
          type="button"
          onClick={() => onToggle(spot, 'visited')}
          className={`rounded-2xl px-3.5 py-2.5 text-xs font-extrabold transition ${spot.visited ? 'bg-emerald-600 text-white' : 'border border-stone-200 bg-white text-zinc-800 hover:bg-stone-100'}`}
        >
          {spot.visited ? '✓ Visited' : 'Mark Visited'}
        </button>
        <NotForMeButton spot={spot} onToggle={onToggle} />
      </div>
    </div>
  )
}

function OriginCard({ origin, allStations, settings, updateSettings, requestGps, stopGps }: Props) {
  const toast = useToast()
  const [query, setQuery] = useState('')
  const [drawer, setDrawer] = useState(false)
  const [stName, setStName] = useState('')
  const [stPref, setStPref] = useState('Tokyo')

  const q = query.trim().toLowerCase()
  const matches = q
    ? allStations
        .filter((s) => s.name.toLowerCase().includes(q) || s.jp.includes(query.trim()) || s.prefecture.toLowerCase().includes(q))
        .slice(0, 8)
    : []

  function selectStation(id: string) {
    stopGps()
    setQuery('')
    updateSettings({ activeStationId: id })
  }

  function saveStation() {
    const name = stName.trim()
    if (!name) return toast('Enter a station name first.', 'error')
    if (settings.customStations.length >= 30) return toast('You can save up to 30 stations.', 'error')
    const center = getPrefecture(stPref)
    const st: Station = { id: `custom_${Date.now().toString(36)}`, name: name.slice(0, 120), jp: '', prefecture: stPref, lat: center.lat, lng: center.lng }
    stopGps()
    updateSettings({ customStations: [...settings.customStations, st], activeStationId: st.id })
    setStName('')
    setDrawer(false)
    toast(`Saved ${name}!`, 'success')
  }

  return (
    <Card>
      <div className="flex flex-col justify-between gap-2 sm:flex-row sm:items-center">
        <div>
          <Eyebrow>Departure Origin</Eyebrow>
          <h2 className="text-base leading-snug font-extrabold text-zinc-900 sm:text-lg">
            {origin.kind === 'gps' ? '📍 My Live GPS Location' : `🚉 ${origin.station.name}${origin.station.jp ? ` (${origin.station.jp})` : ''}`}
          </h2>
          <p className="text-xs text-zinc-500">
            {origin.kind === 'gps'
              ? 'Live device GPS · stays on your device'
              : `${origin.station.prefecture} · Estimating trips from ${origin.station.name}`}
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <button
            type="button"
            onClick={async () => {
              if (origin.kind === 'gps') return stopGps()
              const ok = await requestGps()
              toast(ok ? 'Live GPS location activated!' : 'Location permission denied. Using your station.', ok ? 'success' : 'error')
            }}
            className={`rounded-2xl px-3 py-2 text-xs font-bold transition ${origin.kind === 'gps' ? 'bg-emerald-700 text-white' : 'bg-stone-100 text-zinc-800 hover:bg-stone-200'}`}
          >
            📍 {origin.kind === 'gps' ? 'GPS Active' : 'Use My GPS'}
          </button>
          <button type="button" onClick={() => setDrawer((d) => !d)} className="rounded-2xl bg-stone-100 px-3 py-2 text-xs font-bold text-zinc-800 hover:bg-stone-200">
            + Add Station
          </button>
        </div>
      </div>

      <div className="relative">
        <input
          type="search"
          autoComplete="off"
          aria-label="Search departure station"
          placeholder="Search a station (e.g., Shinjuku, Osaka, Hakata)..."
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          className={inputCls}
        />
        {q && (
          <div className="absolute right-0 left-0 z-20 mt-1.5 max-h-56 divide-y divide-stone-100 overflow-y-auto rounded-2xl border border-stone-200 bg-white shadow-lg">
            {matches.length === 0 ? (
              <div className="px-3.5 py-2.5 text-xs text-zinc-500">No matching station. Use "+ Add Station" to save a custom one.</div>
            ) : (
              matches.map((s) => (
                <button key={s.id} type="button" onClick={() => selectStation(s.id)} className="flex w-full items-center justify-between gap-2 px-3.5 py-2.5 text-left hover:bg-rose-50">
                  <span className="text-xs font-bold text-zinc-900">
                    🚉 {s.name}
                    {s.jp ? ` (${s.jp})` : ''}
                  </span>
                  <span className="text-[11px] font-semibold text-zinc-500">{s.prefecture}</span>
                </button>
              ))
            )}
          </div>
        )}
      </div>

      {settings.customStations.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
          <span className="mr-1 text-[11px] font-bold text-zinc-400">Saved Stations:</span>
          {settings.customStations.map((s) => (
            <span key={s.id} className="inline-flex items-center overflow-hidden rounded-xl text-[11px] font-bold">
              <button
                type="button"
                onClick={() => selectStation(s.id)}
                className={`px-2.5 py-1 transition ${origin.kind === 'station' && origin.station.id === s.id ? 'bg-zinc-900 text-white' : 'bg-stone-100 text-zinc-700 hover:bg-stone-200'}`}
              >
                🚉 {s.name}
              </button>
              <button
                type="button"
                aria-label={`Remove ${s.name}`}
                onClick={() =>
                  updateSettings({
                    customStations: settings.customStations.filter((c) => c.id !== s.id),
                    activeStationId: settings.activeStationId === s.id ? 'tokyo-station' : settings.activeStationId,
                  })
                }
                className="bg-stone-100 px-1.5 py-1 text-zinc-400 hover:bg-rose-50 hover:text-rose-600"
              >
                ✕
              </button>
            </span>
          ))}
        </div>
      )}

      {drawer && (
        <div className="space-y-2.5 rounded-2xl border border-stone-200/80 bg-stone-50 p-3.5">
          <p className="text-xs font-bold text-zinc-800">Save a Custom Departure Station</p>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <input aria-label="Station name" placeholder="Station name (e.g., Nakameguro)" value={stName} onChange={(e) => setStName(e.target.value)} maxLength={120} className={inputCls} />
            <select aria-label="Station prefecture" value={stPref} onChange={(e) => setStPref(e.target.value)} className={inputCls}>
              {PREFECTURES.map((p) => (
                <option key={p.name} value={p.name}>
                  {p.name} ({p.jp})
                </option>
              ))}
            </select>
          </div>
          <div className="flex items-center justify-end gap-2">
            <button type="button" onClick={() => setDrawer(false)} className="rounded-xl px-3 py-1.5 text-xs font-bold text-zinc-500 hover:text-zinc-800">
              Cancel
            </button>
            <button type="button" onClick={saveStation} className="rounded-xl bg-zinc-900 px-3.5 py-1.5 text-xs font-bold text-white hover:bg-zinc-800">
              Save Station
            </button>
          </div>
        </div>
      )}
    </Card>
  )
}
