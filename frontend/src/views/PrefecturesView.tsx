import { useMemo, useState } from 'react'
import { PREFECTURES, REGIONS } from '../core/japan'
import type { Spot } from '../core/types'
import { Card, Eyebrow, inputCls } from '../components/ui'

export function PrefecturesView({ spots, onAdd }: { spots: Spot[]; onAdd: (prefecture: string) => void }) {
  const [region, setRegion] = useState<string>('ALL')

  const { saved, visited } = useMemo(() => {
    const saved = new Map<string, number>()
    const visited = new Map<string, number>()
    for (const s of spots) {
      saved.set(s.prefecture, (saved.get(s.prefecture) ?? 0) + 1)
      if (s.visited) visited.set(s.prefecture, (visited.get(s.prefecture) ?? 0) + 1)
    }
    return { saved, visited }
  }, [spots])

  const visible = PREFECTURES.filter((p) => region === 'ALL' || p.region === region)

  return (
    <section className="space-y-4">
      <Card className="space-y-4">
        <div className="flex flex-col justify-between gap-2 sm:flex-row sm:items-center">
          <div>
            <Eyebrow>Japan Exploration Map</Eyebrow>
            <h2 className="text-base font-extrabold text-zinc-900 sm:text-lg">47 Prefectures Progress</h2>
            <p className="text-xs text-zinc-500">
              {visited.size} visited · {saved.size} with saved spots · 47 total
            </p>
          </div>
          <select aria-label="Region" value={region} onChange={(e) => setRegion(e.target.value)} className={`${inputCls} sm:w-auto`}>
            <option value="ALL">All Regions (47)</option>
            {REGIONS.map((r) => (
              <option key={r} value={r}>
                {r}
              </option>
            ))}
          </select>
        </div>

        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
          {visible.map((p) => {
            const s = saved.get(p.name) ?? 0
            const v = visited.get(p.name) ?? 0
            const badge = v
              ? ['border-emerald-200 bg-emerald-50 text-emerald-700', `✓ ${v}/${s} visited`]
              : s
                ? ['border-rose-200 bg-rose-50 text-rose-700', `${s} saved`]
                : ['border-stone-200 bg-stone-100 text-zinc-500', 'Unexplored']
            return (
              <div key={p.name} className="flex items-center justify-between gap-2 rounded-2xl border border-stone-200/80 bg-stone-50/70 p-3.5">
                <div>
                  <div className="flex items-center gap-1.5">
                    <span className="text-xs font-extrabold text-zinc-900 sm:text-sm">{p.name}</span>
                    <span className="text-xs font-medium text-zinc-400">{p.jp}</span>
                  </div>
                  <span className={`mt-1 inline-block rounded-full border px-2 py-0.5 text-[10px] font-bold ${badge[0]}`}>{badge[1]}</span>
                </div>
                <button
                  type="button"
                  onClick={() => onAdd(p.name)}
                  className="shrink-0 rounded-xl border border-stone-200 bg-white px-3 py-1.5 text-xs font-extrabold text-zinc-800 hover:bg-rose-50 hover:text-rose-700"
                >
                  + Add
                </button>
              </div>
            )
          })}
        </div>
      </Card>
    </section>
  )
}
