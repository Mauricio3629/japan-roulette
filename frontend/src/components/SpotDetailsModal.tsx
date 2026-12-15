import { estimateFareYen, estimateTravelMinutes, formatYen, googleMapsUrl, imageSearchUrl } from '../core/geo'
import type { LatLng, Spot, SpotFlag } from '../core/types'
import { NotForMeButton } from './NotForMeButton'
import { NoteEditor } from './NoteEditor'
import { SpotPhotos } from './SpotPhotos'
import { CloseButton, Modal } from './ui'

export function SpotDetailsModal({
  spot,
  origin,
  onClose,
  onToggle,
  isGuest,
  savingNote,
  onSaveNote,
  onCreateAccount,
}: {
  spot: Spot | null
  origin: LatLng
  onClose: () => void
  onToggle: (spot: Spot, field: SpotFlag) => void
  isGuest: boolean
  savingNote: boolean
  onSaveNote: (spot: Spot, note: string) => void
  onCreateAccount: () => void
}) {
  return (
    <Modal open={!!spot} onClose={onClose} label="Spot details">
      {spot && (
        <>
          {spot.photoNames.length > 0 && <SpotPhotos spot={spot} heightCls="h-48 sm:h-52" rounded={false} />}
          <div className="space-y-4 p-5 sm:p-6">
            <div className="flex items-start justify-between gap-2">
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="rounded-full bg-rose-50 px-2.5 py-0.5 text-[11px] font-bold text-rose-700">{spot.prefecture}</span>
                  <span className="rounded-full bg-stone-100 px-2.5 py-0.5 text-[11px] font-bold text-zinc-700">{spot.vibe}</span>
                  {spot.rating != null && (
                    <span className="rounded-full bg-emerald-50 px-2.5 py-0.5 text-[11px] font-extrabold text-emerald-700">
                      ★ {spot.rating}
                      {spot.reviewCount ? ` (${spot.reviewCount})` : ''}
                    </span>
                  )}
                </div>
                <h3 className="text-lg leading-snug font-black text-zinc-900 sm:text-xl">{spot.name}</h3>
                <p className="text-xs font-medium text-zinc-500">
                  {spot.city} · Est. {estimateTravelMinutes(origin, spot)} min · Fare ~{formatYen(estimateFareYen(origin, spot))}
                </p>
              </div>
              <CloseButton onClick={onClose} label="Close details" />
            </div>

            <p className="rounded-2xl border border-stone-200/70 bg-stone-50 p-3.5 text-xs leading-relaxed text-zinc-600 sm:text-sm">
              {spot.description || `${spot.city}, ${spot.prefecture}`}
            </p>

            <NoteEditor
              spot={spot}
              isGuest={isGuest}
              saving={savingNote}
              onSave={(note) => onSaveNote(spot, note)}
              onCreateAccount={onCreateAccount}
            />

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => onToggle(spot, 'favorite')}
                className={`rounded-2xl px-3.5 py-2.5 text-xs font-extrabold transition ${spot.favorite ? 'bg-amber-100 text-amber-800' : 'bg-stone-100 text-zinc-800 hover:bg-amber-50'}`}
              >
                {spot.favorite ? '★ Favorited' : '☆ Add to Favorites'}
              </button>
              <button
                type="button"
                onClick={() => onToggle(spot, 'visited')}
                className={`rounded-2xl px-3.5 py-2.5 text-xs font-extrabold transition ${spot.visited ? 'bg-emerald-600 text-white' : 'bg-stone-100 text-zinc-800 hover:bg-emerald-50'}`}
              >
                {spot.visited ? '✓ Visited' : 'Mark Visited'}
              </button>
              <NotForMeButton spot={spot} onToggle={onToggle} className="col-span-2" />
            </div>

            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <a
                href={googleMapsUrl(spot)}
                target="_blank"
                rel="noopener noreferrer"
                className="flex items-center justify-center gap-1.5 rounded-2xl bg-zinc-900 px-3.5 py-3 text-xs font-extrabold text-white hover:bg-zinc-800"
              >
                🗺️ Open in Google Maps
              </a>
              <a
                href={imageSearchUrl(spot)}
                target="_blank"
                rel="noopener noreferrer"
                className="flex items-center justify-center gap-1.5 rounded-2xl bg-stone-100 px-3.5 py-3 text-xs font-extrabold text-zinc-800 hover:bg-stone-200"
              >
                🖼️ Image search
              </a>
            </div>
          </div>
        </>
      )}
    </Modal>
  )
}
