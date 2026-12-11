import { useEffect, useState } from 'react'
import type { Spot } from '../core/types'

const MAX = 1000

/**
 * Personal note for one spot. Registered users only: guest sessions live on one device and
 * can disappear, so the server refuses notes from them (403) and we explain why here.
 */
export function NoteEditor({
  spot,
  isGuest,
  saving,
  onSave,
  onCreateAccount,
}: {
  spot: Spot
  isGuest: boolean
  saving: boolean
  onSave: (note: string) => void
  onCreateAccount: () => void
}) {
  const [draft, setDraft] = useState(spot.note)
  const [editing, setEditing] = useState(false)

  // Switching to another spot (or a fresh value from the server) resets the editor.
  useEffect(() => {
    setDraft(spot.note)
    setEditing(false)
  }, [spot.id, spot.note])

  if (isGuest) {
    return (
      <div className="flex items-center justify-between gap-2 rounded-2xl border border-dashed border-amber-300 bg-amber-50/60 px-3.5 py-2.5">
        <span className="text-[11px] font-semibold text-amber-800">📝 Create a free account to keep personal notes on your spots.</span>
        <button
          type="button"
          onClick={onCreateAccount}
          className="shrink-0 rounded-xl bg-amber-500 px-2.5 py-1 text-[11px] font-extrabold text-white hover:bg-amber-600"
        >
          Create account
        </button>
      </div>
    )
  }

  if (!editing) {
    return spot.note ? (
      <div className="space-y-1.5 rounded-2xl border border-amber-200 bg-amber-50 p-3.5">
        <div className="flex items-center justify-between">
          <span className="text-[11px] font-extrabold text-amber-800">📝 Your note</span>
          <button type="button" onClick={() => setEditing(true)} className="text-[11px] font-bold text-amber-800 hover:underline">
            Edit
          </button>
        </div>
        <p className="text-xs leading-relaxed whitespace-pre-line text-amber-950">{spot.note}</p>
      </div>
    ) : (
      <button
        type="button"
        onClick={() => setEditing(true)}
        className="w-full rounded-2xl border border-dashed border-stone-300 px-3.5 py-2.5 text-left text-xs font-bold text-zinc-500 hover:border-amber-400 hover:bg-amber-50/50 hover:text-amber-800"
      >
        📝 Add a personal note (e.g., "order the yuzu ramen", "closed on Mondays")
      </button>
    )
  }

  const changed = draft.trim() !== spot.note
  return (
    <div className="space-y-2 rounded-2xl border border-amber-200 bg-amber-50/60 p-3">
      <label htmlFor={`note-${spot.id}`} className="text-[11px] font-extrabold text-amber-800">
        📝 Your note (only you can see it)
      </label>
      <textarea
        id={`note-${spot.id}`}
        autoFocus
        rows={4}
        maxLength={MAX}
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && (e.metaKey || e.ctrlKey) && changed) onSave(draft.trim())
        }}
        placeholder="What do you want to remember about this place?"
        className="w-full resize-y rounded-xl border border-amber-200 bg-white px-3 py-2 text-xs text-zinc-900 focus:border-amber-500 focus:outline-none sm:text-sm"
      />
      <div className="flex items-center justify-between gap-2">
        <span className="text-[10px] text-zinc-400">
          {draft.length}/{MAX}
        </span>
        <div className="flex items-center gap-2">
          {spot.note && (
            <button type="button" disabled={saving} onClick={() => onSave('')} className="rounded-xl px-2.5 py-1.5 text-[11px] font-bold text-rose-600 hover:bg-rose-50">
              Delete note
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              setDraft(spot.note)
              setEditing(false)
            }}
            className="rounded-xl px-2.5 py-1.5 text-[11px] font-bold text-zinc-500 hover:text-zinc-800"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={saving || !changed}
            onClick={() => onSave(draft.trim())}
            className="rounded-xl bg-amber-500 px-3 py-1.5 text-[11px] font-extrabold text-white hover:bg-amber-600 disabled:opacity-50"
          >
            {saving ? 'Saving…' : 'Save note'}
          </button>
        </div>
      </div>
    </div>
  )
}
