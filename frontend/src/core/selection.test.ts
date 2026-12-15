import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { BULK_DELETE_MAX, chunk, createPendingDelete, groupState, quickSelect, setSelected } from './selection'
import type { Spot } from './types'

function spot(id: string, visited = false): Spot {
  return {
    id, placeId: '', name: id, city: 'Shibuya-ku', prefecture: 'Tokyo', vibe: 'Food & Ramen',
    description: '', note: '', lat: null, lng: null, rating: null, reviewCount: 0, photoNames: [],
    favorite: false, visited, excluded: false, source: 'manual', createdAt: null, updatedAt: null,
  }
}

describe('selection helpers', () => {
  const spots = [spot('a', true), spot('b'), spot('c', true)]

  it('quick-selects by visited status', () => {
    expect(quickSelect(spots, 'all')).toEqual(['a', 'b', 'c'])
    expect(quickSelect(spots, 'visited')).toEqual(['a', 'c'])
    expect(quickSelect(spots, 'unvisited')).toEqual(['b'])
    const withExcluded = [...spots, { ...spot('d'), excluded: true }]
    expect(quickSelect(withExcluded, 'excluded')).toEqual(['d'])
  })

  it('adds and removes groups without mutating the original', () => {
    const start = new Set(['a'])
    const added = setSelected(start, ['b', 'c'], true)
    expect([...added].sort()).toEqual(['a', 'b', 'c'])
    expect([...start]).toEqual(['a'])
    expect([...setSelected(added, ['a', 'b'], false)]).toEqual(['c'])
  })

  it('reports tri-state for a group', () => {
    const sel = new Set(['a'])
    expect(groupState(sel, ['b', 'c'])).toBe('none')
    expect(groupState(sel, ['a', 'b'])).toBe('some')
    expect(groupState(sel, ['a'])).toBe('all')
  })

  it('chunks to the API limit', () => {
    const ids = Array.from({ length: 450 }, (_, i) => `s${i}`)
    const parts = chunk(ids)
    expect(parts.map((p) => p.length)).toEqual([BULK_DELETE_MAX, BULK_DELETE_MAX, 50])
    expect(parts.flat()).toEqual(ids)
    expect(chunk([])).toEqual([])
  })
})

describe('createPendingDelete', () => {
  beforeEach(() => vi.useFakeTimers())
  afterEach(() => vi.useRealTimers())

  it('commits only after the delay', () => {
    const commit = vi.fn()
    const q = createPendingDelete({ delayMs: 5000, commit })
    q.schedule(['a', 'b'])
    vi.advanceTimersByTime(4999)
    expect(commit).not.toHaveBeenCalled()
    vi.advanceTimersByTime(1)
    expect(commit).toHaveBeenCalledWith(['a', 'b'])
    expect(q.pending).toBeNull()
  })

  it('undo cancels the request entirely', () => {
    const commit = vi.fn()
    const q = createPendingDelete({ delayMs: 5000, commit })
    q.schedule(['a'])
    expect(q.undo()).toEqual(['a'])
    vi.advanceTimersByTime(10_000)
    expect(commit).not.toHaveBeenCalled()
    expect(q.undo()).toBeNull()
  })

  it('a new batch sends the previous one immediately', () => {
    const commit = vi.fn()
    const q = createPendingDelete({ delayMs: 5000, commit })
    q.schedule(['a'])
    q.schedule(['b'])
    expect(commit).toHaveBeenCalledTimes(1)
    expect(commit).toHaveBeenCalledWith(['a'])
    expect(q.pending).toEqual(['b'])
    q.flush()
    expect(commit).toHaveBeenLastCalledWith(['b'])
    vi.advanceTimersByTime(10_000)
    expect(commit).toHaveBeenCalledTimes(2) // the cleared timer never fires again
  })

  it('ignores empty batches', () => {
    const commit = vi.fn()
    const q = createPendingDelete({ delayMs: 5000, commit })
    q.schedule([])
    expect(q.pending).toBeNull()
    vi.advanceTimersByTime(10_000)
    expect(commit).not.toHaveBeenCalled()
  })
})
