import type { Spot, SpotFlag } from '../core/types'

/** "Not for me" toggle, shared by the details modal and the roulette's winner card. */
export function NotForMeButton({ spot, onToggle, className = '' }: {
  spot: Spot
  onToggle: (spot: Spot, field: SpotFlag) => void
  className?: string
}) {
  return (
    <button
      type="button"
      aria-pressed={spot.excluded}
      onClick={() => onToggle(spot, 'excluded')}
      title={spot.excluded ? 'Let it come up in the roulette again' : "Never show this spot in the roulette (allergies, not interested...)"}
      className={`rounded-2xl px-3.5 py-2.5 text-xs font-extrabold transition ${spot.excluded ? 'bg-rose-600 text-white hover:bg-rose-700' : 'border border-stone-200 bg-white text-zinc-700 hover:border-rose-300 hover:bg-rose-50'} ${className}`}
    >
      {spot.excluded ? '🚫 Not for me · Undo' : '🚫 Not for me'}
    </button>
  )
}
