/** "N spots deleted · Undo" with a bar that runs out when the delete is actually sent. */
export function UndoBar({
  waiting,
  durationMs,
  onUndo,
}: {
  waiting: { batch: number; count: number } | null
  durationMs: number
  onUndo: () => void
}) {
  if (!waiting) return null
  const { batch, count } = waiting
  return (
    <div
      key={batch}
      role="status"
      aria-live="polite"
      className="animate-pop-in fixed bottom-4 left-1/2 z-[55] w-[92%] max-w-md -translate-x-1/2 overflow-hidden rounded-2xl border border-zinc-800 bg-zinc-900 text-white shadow-xl"
    >
      <div className="flex items-center justify-between gap-3 px-4 py-3">
        <span className="text-xs font-bold">
          🗑️ {count} spot{count === 1 ? '' : 's'} deleted
        </span>
        <button
          type="button"
          onClick={onUndo}
          className="rounded-xl bg-white/10 px-3 py-1.5 text-xs font-extrabold text-amber-300 hover:bg-white/20"
        >
          Undo
        </button>
      </div>
      <div
        aria-hidden
        className="h-1 origin-left bg-amber-300"
        style={{ animation: `jr-shrink ${durationMs}ms linear forwards` }}
      />
    </div>
  )
}
