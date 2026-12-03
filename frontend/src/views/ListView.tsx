import { useMemo, useRef, useState } from 'react'
import { ApiError } from '../core/api'
import { estimateTravelMinutes } from '../core/geo'
import { CITY_SUGGESTIONS, detectPrefecture, getPrefecture, PREFECTURES, validateCityPrefecture } from '../core/japan'
import { VIBE_EMOJI, VIBES, type DiscoverInput, type LatLng, type Spot, type UserSettings, type Vibe } from '../core/types'
import { useToast } from '../components/Toast'
import { Card, Eyebrow, Field, inputCls } from '../components/ui'
import type { useSpotMutations } from '../hooks/useData'

type Mutations = ReturnType<typeof useSpotMutations>
type StatusFilter = 'ALL' | 'FAVORITES' | 'UNVISITED' | 'VISITED'

interface Props {
  spots: Spot[]
  origin: LatLng
  mutations: Mutations
  settings: UserSettings
  updateSettings: (patch: Partial<UserSettings>) => void
  presetPrefecture: string
  onToggle: (spot: Spot, field: 'favorite' | 'visited') => void
  onOpenDetails: (id: string) => void
}

const errMsg = (e: unknown) => (e instanceof ApiError ? e.message : 'Something went wrong. Please try again.')

export function ListView(props: Props) {
  return (
    <section className="space-y-4">
      <Explorer {...props} />
      <SavedList {...props} />
    </section>
  )
}

function Explorer({ mutations, settings, updateSettings, presetPrefecture }: Props) {
  const toast = useToast()
  const [city, setCity] = useState('')
  const [pref, setPref] = useState(presetPrefecture)
  const [category, setCategory] = useState<Vibe | 'ALL'>('ALL')
  const [count, setCount] = useState<DiscoverInput['count']>(5)
  const [banner, setBanner] = useState<{ tone: 'ok' | 'warn' | 'err'; text: string } | null>(null)
  const [manualOpen, setManualOpen] = useState(false)

  const mismatch = city.trim() && pref ? validateCityPrefecture(city, pref) : { valid: true as const }

  function onCityChange(v: string) {
    setCity(v)
    const detected = detectPrefecture(v)
    if (detected) setPref(detected)
  }

  async function fetchSpots(cityArg = city, prefArg = pref) {
    const area = cityArg.trim()
    let prefecture = prefArg
    if (!area && !prefecture) return toast('Enter a city/ward or pick a prefecture first.', 'error')
    if (area && !prefecture) {
      const auto = detectPrefecture(area)
      if (!auto) return toast(`Please select the prefecture for "${area}".`, 'error')
      prefecture = auto
      setPref(auto)
    }
    const check = area ? validateCityPrefecture(area, prefecture) : { valid: true as const }
    if (!check.valid) return toast(check.message, 'error')

    if (area) {
      const recent = [{ city: area, prefecture }, ...settings.recentAreas.filter((r) => !(r.city.toLowerCase() === area.toLowerCase() && r.prefecture === prefecture))]
      updateSettings({ recentAreas: recent.slice(0, 4) })
    }

    setBanner(null)
    try {
      const res = await mutations.discover.mutateAsync({ prefecture, area: area || undefined, category, count })
      const where = area ? `${area}, ${prefecture}` : `random areas of ${prefecture}`
      if (res.added.length === 0) setBanner({ tone: 'warn', text: 'Nothing new found here. Try another category or area.' })
      else if (res.exhausted) setBanner({ tone: 'ok', text: `Added ${res.added.length} from ${where}. That's all we found, so try another category for more.` })
      else setBanner({ tone: 'ok', text: `Added ${res.added.length} top-rated spots from ${where}!` })
    } catch (e) {
      setBanner({ tone: 'err', text: errMsg(e) })
    }
  }

  const busy = mutations.discover.isPending
  const BANNER = { ok: 'bg-emerald-50 border-emerald-200 text-emerald-800', warn: 'bg-amber-50 border-amber-200 text-amber-800', err: 'bg-rose-50 border-rose-200 text-rose-700' }

  return (
    <Card className="space-y-3.5">
      <div className="flex items-start justify-between gap-2">
        <div>
          <Eyebrow>Destination Explorer</Eyebrow>
          <h2 className="text-base font-extrabold text-zinc-900 sm:text-lg">Add Top-Rated Spots to Your List</h2>
          <p className="text-xs text-zinc-500">4.5★–5.0★ places first. Leave the city empty to explore random areas of a prefecture.</p>
        </div>
        <button type="button" onClick={() => setManualOpen((o) => !o)} className="shrink-0 rounded-xl bg-stone-100 px-3 py-1.5 text-xs font-bold text-zinc-800 hover:bg-stone-200">
          + Manual Spot
        </button>
      </div>

      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
        <Field label="City / Ward / Area" htmlFor="x-city">
          <input id="x-city" list="jp-cities" autoComplete="off" maxLength={80} placeholder="e.g., Shibuya-ku, Kamakura, Otaru..." value={city} onChange={(e) => onCityChange(e.target.value)} className={inputCls} />
          <datalist id="jp-cities">
            {CITY_SUGGESTIONS.map((c) => (
              <option key={c} value={c} />
            ))}
          </datalist>
        </Field>
        <Field label="Prefecture" htmlFor="x-pref">
          <select id="x-pref" value={pref} onChange={(e) => setPref(e.target.value)} className={inputCls}>
            <option value="">-- Select Prefecture --</option>
            {PREFECTURES.map((p) => (
              <option key={p.name} value={p.name}>
                {p.name} ({p.jp})
              </option>
            ))}
          </select>
        </Field>
      </div>

      {!mismatch.valid && (
        <div role="alert" className="rounded-2xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-semibold text-rose-700">
          {mismatch.message}
        </div>
      )}

      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
        <Field label="Category" htmlFor="x-cat">
          <select id="x-cat" value={category} onChange={(e) => setCategory(e.target.value as Vibe | 'ALL')} className={inputCls}>
            <option value="ALL">✨ All Top Highlights</option>
            {VIBES.map((v) => (
              <option key={v} value={v}>
                {VIBE_EMOJI[v]} {v}
              </option>
            ))}
          </select>
        </Field>
        <Field label="How Many to Add" htmlFor="x-count">
          <select id="x-count" value={count} onChange={(e) => setCount(Number(e.target.value) as DiscoverInput['count'])} className={inputCls}>
            {[3, 5, 8, 10].map((n) => (
              <option key={n} value={n}>
                {n} spots
              </option>
            ))}
          </select>
        </Field>
      </div>

      {settings.recentAreas.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
          <span className="mr-1 text-[11px] font-bold text-zinc-400">Recent:</span>
          {settings.recentAreas.map((r) => (
            <button
              key={`${r.city}|${r.prefecture}`}
              type="button"
              disabled={busy}
              onClick={() => {
                setCity(r.city)
                setPref(r.prefecture)
                void fetchSpots(r.city, r.prefecture)
              }}
              className="rounded-xl border border-stone-200/80 bg-stone-100 px-2.5 py-1 text-[11px] font-bold text-zinc-700 hover:bg-rose-50 hover:text-rose-700"
            >
              {r.city} · {r.prefecture}
            </button>
          ))}
        </div>
      )}

      <button
        type="button"
        disabled={busy || !mismatch.valid}
        onClick={() => void fetchSpots()}
        className="flex w-full items-center justify-center gap-2 rounded-2xl bg-zinc-900 px-4 py-3 text-xs font-bold text-white transition hover:bg-zinc-800 disabled:opacity-60 sm:text-sm"
      >
        {busy ? (city.trim() ? '⏳ Searching 4.5★–5.0★ places...' : `🎲 Exploring random areas of ${pref}...`) : '🔍 Fetch Top-Rated Spots'}
      </button>

      {banner && <div className={`rounded-2xl border px-3.5 py-2.5 text-xs font-bold ${BANNER[banner.tone]}`}>{banner.text}</div>}

      {manualOpen && <ManualSpotForm mutations={mutations} onDone={() => setManualOpen(false)} />}
    </Card>
  )
}

function ManualSpotForm({ mutations, onDone }: { mutations: Mutations; onDone: () => void }) {
  const toast = useToast()
  const [name, setName] = useState('')
  const [city, setCity] = useState('')
  const [pref, setPref] = useState('Tokyo')
  const [vibe, setVibe] = useState<Vibe>('Scenic & Views')
  const [desc, setDesc] = useState('')

  async function save() {
    if (!name.trim()) return toast('Enter a spot name first.', 'error')
    const check = city.trim() ? validateCityPrefecture(city, pref) : { valid: true as const }
    if (!check.valid) return toast(check.message, 'error')
    try {
      await mutations.create.mutateAsync({
        name: name.trim(),
        city: city.trim() || pref,
        prefecture: pref,
        vibe,
        description: desc.trim() || `Custom spot in ${city.trim() || pref}, ${pref}`,
      })
      toast(`Added "${name.trim()}" to your list!`, 'success')
      onDone()
    } catch (e) {
      toast(errMsg(e), 'error')
    }
  }

  return (
    <div className="space-y-2.5 rounded-2xl border border-stone-200/90 bg-stone-50 p-3.5">
      <p className="text-xs font-extrabold text-zinc-800">Add a Custom Spot Manually</p>
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        <input aria-label="Spot name" maxLength={120} placeholder="Spot name (e.g., Fuglen Tokyo)" value={name} onChange={(e) => setName(e.target.value)} className={inputCls} />
        <input
          aria-label="Spot city"
          maxLength={120}
          placeholder="City / Ward (e.g., Shibuya-ku)"
          value={city}
          onChange={(e) => {
            setCity(e.target.value)
            const d = detectPrefecture(e.target.value)
            if (d) setPref(d)
          }}
          className={inputCls}
        />
        <select aria-label="Spot prefecture" value={pref} onChange={(e) => setPref(e.target.value)} className={inputCls}>
          {PREFECTURES.map((p) => (
            <option key={p.name} value={p.name}>
              {p.name} ({p.jp})
            </option>
          ))}
        </select>
        <select aria-label="Spot vibe" value={vibe} onChange={(e) => setVibe(e.target.value as Vibe)} className={inputCls}>
          {VIBES.map((v) => (
            <option key={v} value={v}>
              {VIBE_EMOJI[v]} {v}
            </option>
          ))}
        </select>
      </div>
      <input aria-label="Spot note" maxLength={600} placeholder="Short note or highlight (optional)" value={desc} onChange={(e) => setDesc(e.target.value)} className={inputCls} />
      <div className="flex justify-end gap-2">
        <button type="button" onClick={onDone} className="rounded-xl px-3 py-1.5 text-xs font-bold text-zinc-500">
          Cancel
        </button>
        <button type="button" disabled={mutations.create.isPending} onClick={() => void save()} className="rounded-xl bg-rose-600 px-3.5 py-1.5 text-xs font-bold text-white hover:bg-rose-700 disabled:opacity-60">
          Save Spot
        </button>
      </div>
    </div>
  )
}

function SavedList({ spots, origin, mutations, onToggle, onOpenDetails }: Props) {
  const toast = useToast()
  const [status, setStatus] = useState<StatusFilter>('ALL')
  const [q, setQ] = useState('')
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({})
  const fileRef = useRef<HTMLInputElement>(null)

  const counts = {
    ALL: spots.length,
    FAVORITES: spots.filter((s) => s.favorite).length,
    VISITED: spots.filter((s) => s.visited).length,
    UNVISITED: spots.filter((s) => !s.visited).length,
  }

  const tree = useMemo(() => {
    const needle = q.trim().toLowerCase()
    const filtered = spots.filter((s) => {
      if (status === 'FAVORITES' && !s.favorite) return false
      if (status === 'VISITED' && !s.visited) return false
      if (status === 'UNVISITED' && s.visited) return false
      if (needle && !`${s.name} ${s.city} ${s.prefecture} ${s.vibe} ${s.description}`.toLowerCase().includes(needle)) return false
      return true
    })
    const groups = new Map<string, Map<string, Spot[]>>()
    for (const s of filtered) {
      const cities = groups.get(s.prefecture) ?? new Map<string, Spot[]>()
      cities.set(s.city, [...(cities.get(s.city) ?? []), s])
      groups.set(s.prefecture, cities)
    }
    return [...groups.entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([pref, cities]) => ({ pref, cities: [...cities.entries()].sort(([a], [b]) => a.localeCompare(b)) }))
  }, [spots, status, q])

  const toggle = (key: string) => setCollapsed((c) => ({ ...c, [key]: !c[key] }))

  function exportBackup() {
    const backup = {
      app: 'Japan Day-Trip Roulette',
      version: 2,
      exportedAt: new Date().toISOString(),
      spots: spots.map(({ id, placeId, name, city, prefecture, vibe, description, lat, lng, rating, reviewCount }) => ({
        id, placeId, name, city, prefecture, vibe, description, lat, lng, rating, reviewCount,
      })),
      favoriteIds: Object.fromEntries(spots.filter((s) => s.favorite).map((s) => [s.id, true])),
      visitedIds: Object.fromEntries(spots.filter((s) => s.visited).map((s) => [s.id, true])),
    }
    const url = URL.createObjectURL(new Blob([JSON.stringify(backup, null, 2)], { type: 'application/json' }))
    const a = Object.assign(document.createElement('a'), { href: url, download: `japan-daytrip-backup-${new Date().toISOString().slice(0, 10)}.json` })
    a.click()
    URL.revokeObjectURL(url)
    toast('Backup exported!', 'success')
  }

  async function importFile(file: File) {
    if (file.size > 2_000_000) return toast('Backup file is too large (max 2 MB).', 'error')
    try {
      const parsed: unknown = JSON.parse(await file.text())
      const r = await mutations.importBackup.mutateAsync(parsed)
      toast(`Imported ${r.imported} spot${r.imported === 1 ? '' : 's'}${r.skipped ? `, skipped ${r.skipped}` : ''}.`, 'success')
    } catch (e) {
      toast(e instanceof SyntaxError ? 'That file is not valid JSON.' : errMsg(e), 'error')
    }
  }

  const PILLS: [StatusFilter, string][] = [['ALL', 'All'], ['FAVORITES', '★ Favorites'], ['UNVISITED', 'Non Visited'], ['VISITED', '✓ Visited']]

  return (
    <Card className="space-y-3.5">
      <div className="flex flex-col justify-between gap-2.5 sm:flex-row sm:items-center">
        <div>
          <h2 className="text-base font-extrabold text-zinc-900 sm:text-lg">Saved Destinations ({spots.length})</h2>
          <p className="text-xs text-zinc-500">Grouped by Prefecture &gt; City. Tap ★ to favorite or Visit to exclude from spins.</p>
        </div>
        <input type="search" aria-label="Search saved spots" placeholder="Search saved spots..." value={q} onChange={(e) => setQ(e.target.value)} className={`${inputCls} sm:w-56`} />
      </div>

      <div className="flex flex-wrap items-center gap-1.5">
        {PILLS.map(([k, label]) => (
          <button
            key={k}
            type="button"
            aria-pressed={status === k}
            onClick={() => setStatus(k)}
            className={`rounded-xl px-3 py-1.5 text-xs font-bold transition ${status === k ? 'bg-zinc-900 text-white' : 'bg-stone-100 text-zinc-700 hover:bg-stone-200'}`}
          >
            {label} ({counts[k]})
          </button>
        ))}
      </div>

      <div className="space-y-3">
        {tree.length === 0 ? (
          <div className="space-y-1 rounded-2xl border border-dashed border-stone-200 bg-stone-50 p-8 text-center">
            <p className="text-sm font-extrabold text-zinc-700">No destinations to show</p>
            <p className="text-xs text-zinc-500">
              {spots.length === 0 ? 'Use the Destination Explorer above to add your first spots!' : 'Try another status filter or clear your search.'}
            </p>
          </div>
        ) : (
          tree.map(({ pref, cities }) => {
            const total = cities.reduce((n, [, xs]) => n + xs.length, 0)
            const prefOpen = !collapsed[pref]
            return (
              <div key={pref} className="overflow-hidden rounded-3xl border border-stone-200 bg-white">
                <button type="button" aria-expanded={prefOpen} onClick={() => toggle(pref)} className="flex w-full items-center justify-between bg-stone-50 px-4 py-3 text-left transition hover:bg-stone-100/80">
                  <div className="flex items-center gap-2">
                    <span className="text-xs text-zinc-500">{prefOpen ? '▼' : '▶'}</span>
                    <span className="text-sm font-black text-zinc-900">{pref}</span>
                    <span className="text-xs font-semibold text-zinc-400">{getPrefecture(pref).jp}</span>
                  </div>
                  <span className="rounded-full border border-stone-200 bg-white px-2.5 py-0.5 text-[11px] font-extrabold text-zinc-700">
                    {total} spot{total === 1 ? '' : 's'}
                  </span>
                </button>
                {prefOpen && (
                  <div className="space-y-2.5 p-3">
                    {cities.map(([city, citySpots]) => {
                      const key = `${pref}::${city}`
                      const cityOpen = !collapsed[key]
                      return (
                        <div key={key} className="space-y-2 rounded-2xl border border-stone-200/70 bg-stone-50/90 p-2.5">
                          <button type="button" aria-expanded={cityOpen} onClick={() => toggle(key)} className="flex w-full items-center justify-between px-1 py-0.5 text-left">
                            <span className="flex items-center gap-1.5 text-xs font-extrabold text-zinc-800">
                              <span className="text-[10px] text-zinc-400">{cityOpen ? '▼' : '▶'}</span>📍 {city}
                            </span>
                            <span className="text-[11px] font-bold text-zinc-500">
                              {citySpots.length} spot{citySpots.length === 1 ? '' : 's'}
                            </span>
                          </button>
                          {cityOpen && (
                            <div className="space-y-2">
                              {citySpots.map((s) => (
                                <SpotRow key={s.id} spot={s} origin={origin} onToggle={onToggle} onOpenDetails={onOpenDetails} onDelete={() => mutations.remove.mutate(s.id, { onError: (e) => toast(errMsg(e), 'error') })} />
                              ))}
                            </div>
                          )}
                        </div>
                      )
                    })}
                  </div>
                )}
              </div>
            )
          })
        )}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-stone-100 pt-3">
        <span className="text-[11px] font-medium text-zinc-400">Need a file copy? Export or merge a backup anytime.</span>
        <div className="flex items-center gap-2">
          <button type="button" onClick={exportBackup} disabled={spots.length === 0} className="rounded-xl bg-stone-100 px-3 py-1.5 text-xs font-bold text-zinc-700 hover:bg-stone-200 disabled:opacity-50">
            📤 Export Backup
          </button>
          <button type="button" disabled={mutations.importBackup.isPending} onClick={() => fileRef.current?.click()} className="rounded-xl bg-stone-100 px-3 py-1.5 text-xs font-bold text-zinc-700 hover:bg-stone-200">
            📥 Import Backup
          </button>
          <input
            ref={fileRef}
            type="file"
            accept=".json,application/json"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0]
              e.target.value = ''
              if (f) void importFile(f)
            }}
          />
        </div>
      </div>
    </Card>
  )
}

function SpotRow({ spot, origin, onToggle, onOpenDetails, onDelete }: {
  spot: Spot
  origin: LatLng
  onToggle: Props['onToggle']
  onOpenDetails: (id: string) => void
  onDelete: () => void
}) {
  const [confirming, setConfirming] = useState(false)
  return (
    <div className={`flex flex-col justify-between gap-2.5 rounded-2xl border border-stone-200/90 bg-white p-3 sm:flex-row sm:items-center ${spot.visited ? 'opacity-70' : ''}`}>
      <div className="min-w-0 space-y-0.5">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className={`text-xs font-extrabold text-zinc-900 sm:text-sm ${spot.visited ? 'line-through' : ''}`}>{spot.name}</span>
          {spot.rating != null && <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-extrabold text-emerald-700">★ {spot.rating}</span>}
        </div>
        <p className="text-[11px] font-medium text-zinc-500">
          {spot.vibe} · ~{estimateTravelMinutes(origin, spot)} min
        </p>
      </div>
      <div className="flex shrink-0 items-center gap-1.5">
        <button
          type="button"
          aria-label={spot.favorite ? 'Remove favorite' : 'Add favorite'}
          onClick={() => onToggle(spot, 'favorite')}
          className={`flex h-8 w-8 items-center justify-center rounded-xl border text-sm font-bold transition ${spot.favorite ? 'border-amber-300 bg-amber-50 text-amber-500' : 'border-stone-200 bg-stone-50 text-zinc-400 hover:text-amber-500'}`}
        >
          {spot.favorite ? '★' : '☆'}
        </button>
        <button type="button" onClick={() => onOpenDetails(spot.id)} className="rounded-xl bg-stone-100 px-2.5 py-1.5 text-[11px] font-bold text-zinc-800 hover:bg-stone-200">
          Details
        </button>
        <button
          type="button"
          onClick={() => onToggle(spot, 'visited')}
          className={`rounded-xl px-2.5 py-1.5 text-[11px] font-bold transition ${spot.visited ? 'bg-emerald-600 text-white' : 'bg-stone-100 text-zinc-700 hover:bg-stone-200'}`}
        >
          {spot.visited ? '✓ Visited' : 'Visit'}
        </button>
        {confirming ? (
          <button type="button" onClick={onDelete} onBlur={() => setConfirming(false)} autoFocus className="rounded-xl bg-rose-600 px-2.5 py-1.5 text-[11px] font-bold text-white">
            Delete?
          </button>
        ) : (
          <button type="button" aria-label={`Remove ${spot.name}`} onClick={() => setConfirming(true)} className="flex h-8 w-8 items-center justify-center rounded-xl bg-stone-50 text-xs font-bold text-zinc-400 hover:bg-rose-50 hover:text-rose-600">
            ✕
          </button>
        )}
      </div>
    </div>
  )
}
