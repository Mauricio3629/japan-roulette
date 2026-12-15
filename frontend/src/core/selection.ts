// Pure helpers for "Select & delete". No DOM, no React: reusable from the future Expo app.
import type { Spot } from './types'

/** Mirrors the backend limit on POST /api/spots/bulk-delete. */
export const BULK_DELETE_MAX = 200

export type QuickSelect = 'all' | 'visited' | 'unvisited' | 'excluded'

/** IDs of the given spots that match a quick-select chip. */
export function quickSelect(spots: readonly Spot[], kind: QuickSelect): string[] {
  const match: Record<QuickSelect, (s: Spot) => boolean> = {
    all: () => true,
    visited: (s) => s.visited,
    unvisited: (s) => !s.visited,
    excluded: (s) => s.excluded,
  }
  return spots.filter(match[kind]).map((s) => s.id)
}

/** Adds (on=true) or removes (on=false) a group of IDs. Returns a new Set; never mutates. */
export function setSelected(sel: ReadonlySet<string>, ids: readonly string[], on: boolean): Set<string> {
  const next = new Set(sel)
  for (const id of ids) {
    if (on) next.add(id)
    else next.delete(id)
  }
  return next
}

/** Tri-state for a group checkbox (e.g. a whole prefecture). */
export function groupState(sel: ReadonlySet<string>, ids: readonly string[]): 'none' | 'some' | 'all' {
  const n = ids.filter((id) => sel.has(id)).length
  return n === 0 ? 'none' : n === ids.length ? 'all' : 'some'
}

/** Splits a list into chunks the API accepts. */
export function chunk<T>(xs: readonly T[], size = BULK_DELETE_MAX): T[][] {
  if (size < 1) throw new Error('chunk size must be >= 1')
  const out: T[][] = []
  for (let i = 0; i < xs.length; i += size) out.push(xs.slice(i, i + size))
  return out
}

interface Timers {
  set: (fn: () => void, ms: number) => unknown
  clear: (handle: unknown) => void
}

const realTimers: Timers = {
  set: (fn, ms) => setTimeout(fn, ms),
  clear: (h) => clearTimeout(h as ReturnType<typeof setTimeout>),
}

/**
 * A delete that waits `delayMs` before it is sent, so the user can Undo.
 * Only one batch waits at a time: scheduling a new one sends the previous one right away.
 */
export function createPendingDelete(opts: {
  delayMs: number
  commit: (ids: string[]) => void | Promise<void>
  timers?: Timers
}) {
  const timers = opts.timers ?? realTimers
  let pending: { ids: string[]; handle: unknown } | null = null

  function flush(): void {
    if (!pending) return
    const { ids, handle } = pending
    pending = null
    timers.clear(handle)
    void opts.commit(ids)
  }

  return {
    schedule(ids: readonly string[]): void {
      flush()
      const copy = [...ids]
      if (copy.length === 0) return
      pending = { ids: copy, handle: timers.set(flush, opts.delayMs) }
    },
    /** Cancels the waiting batch. Returns its IDs, or null if nothing was waiting. */
    undo(): string[] | null {
      if (!pending) return null
      const { ids, handle } = pending
      pending = null
      timers.clear(handle)
      return ids
    },
    /** Sends the waiting batch now (e.g. the page is being closed). */
    flush,
    get pending(): readonly string[] | null {
      return pending?.ids ?? null
    },
  }
}

export type PendingDelete = ReturnType<typeof createPendingDelete>
