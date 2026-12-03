import { useState } from 'react'
import { imageSearchUrl } from '../core/geo'
import type { Spot } from '../core/types'
import { usePhotoUrl } from '../hooks/useData'

/** Photo carousel. Photo names are swapped for key-less URLs by the backend, one at a time. */
export function SpotPhotos({ spot, heightCls = 'h-44 sm:h-52', rounded = true }: {
  spot: Spot
  heightCls?: string
  rounded?: boolean
}) {
  const [idx, setIdx] = useState(0)
  const [broken, setBroken] = useState(false)
  const names = spot.photoNames
  const current = names[Math.min(idx, names.length - 1)]
  const { data: url, isLoading, isError } = usePhotoUrl(current)

  if (names.length === 0 || broken || isError) {
    return (
      <div className="flex items-center justify-between gap-2 rounded-2xl border border-stone-200/80 bg-white/80 px-3.5 py-2.5">
        <span className="text-[11px] font-semibold text-zinc-500">No photos saved for this spot.</span>
        <a
          href={imageSearchUrl(spot)}
          target="_blank"
          rel="noopener noreferrer"
          className="shrink-0 rounded-xl bg-zinc-900 px-2.5 py-1 text-[11px] font-bold text-white hover:bg-zinc-800"
        >
          🖼️ Search images
        </a>
      </div>
    )
  }

  const step = (dir: number) => setIdx((i) => (i + dir + names.length) % names.length)

  return (
    <div className={`relative w-full overflow-hidden bg-stone-200 select-none ${heightCls} ${rounded ? 'rounded-2xl' : ''}`}>
      {isLoading || !url ? (
        <div className="h-full w-full animate-pulse bg-stone-200" />
      ) : (
        <img
          src={url}
          alt={spot.name}
          referrerPolicy="no-referrer"
          className="h-full w-full object-cover"
          onError={() => setBroken(true)}
        />
      )}
      {names.length > 1 && (
        <>
          <button
            type="button"
            aria-label="Previous photo"
            onClick={() => step(-1)}
            className="absolute top-1/2 left-2 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-full bg-black/55 text-sm font-bold text-white backdrop-blur-xs hover:bg-black/75"
          >
            ‹
          </button>
          <button
            type="button"
            aria-label="Next photo"
            onClick={() => step(1)}
            className="absolute top-1/2 right-2 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-full bg-black/55 text-sm font-bold text-white backdrop-blur-xs hover:bg-black/75"
          >
            ›
          </button>
          <span className="absolute bottom-2 left-2 rounded-full bg-black/60 px-2.5 py-0.5 text-[10px] font-bold text-white">
            {idx + 1} / {names.length}
          </span>
        </>
      )}
    </div>
  )
}
