import { describe, expect, it } from 'vitest'
import {
  drillResultsReducer,
  emptyDrillResults,
  loadDrillResults,
  saveDrillResults,
  storageKey,
  type StorageLike,
} from '../results'
import type { DrillResult } from '../schema'

const COURSE = 'first-tack-v1'

const fakeStorage = () => {
  const map = new Map<string, string>()
  const storage: StorageLike = {
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => void map.set(k, v),
    removeItem: (k) => void map.delete(k),
  }
  return { map, storage }
}

const result = (over: Partial<DrillResult> = {}): DrillResult => ({
  drillId: 'd-hold-close-haul',
  subSkill: 'hold-close-hauled',
  passed: true,
  simElapsedS: 6.2,
  criteriaVersion: 1,
  attemptId: 'a1',
  at: 1000,
  ...over,
})

describe('drillResultsReducer', () => {
  it('appends a result to its drill attempt list', () => {
    const s = drillResultsReducer(emptyDrillResults(COURSE), { type: 'recordResult', result: result() })
    expect(s.drills['d-hold-close-haul']).toHaveLength(1)
  })

  it('is idempotent per attemptId (recording the same attempt twice is a no-op)', () => {
    let s = drillResultsReducer(emptyDrillResults(COURSE), { type: 'recordResult', result: result({ attemptId: 'x' }) })
    s = drillResultsReducer(s, { type: 'recordResult', result: result({ attemptId: 'x', passed: false }) })
    expect(s.drills['d-hold-close-haul']).toHaveLength(1)
    expect(s.drills['d-hold-close-haul'][0].passed).toBe(true) // first write wins
  })

  it('keeps distinct attempts', () => {
    let s = drillResultsReducer(emptyDrillResults(COURSE), { type: 'recordResult', result: result({ attemptId: 'a1' }) })
    s = drillResultsReducer(s, { type: 'recordResult', result: result({ attemptId: 'a2', passed: false }) })
    expect(s.drills['d-hold-close-haul']).toHaveLength(2)
  })

  it('never mutates its input', () => {
    const start = Object.freeze(emptyDrillResults(COURSE))
    expect(() => drillResultsReducer(start, { type: 'recordResult', result: result() })).not.toThrow()
    expect(Object.keys(start.drills)).toHaveLength(0)
  })
})

describe('loadDrillResults / saveDrillResults', () => {
  it('round-trips a saved payload', () => {
    const { storage } = fakeStorage()
    const s = drillResultsReducer(emptyDrillResults(COURSE), { type: 'recordResult', result: result() })
    expect(saveDrillResults(s, { storage }).ok).toBe(true)
    expect(loadDrillResults(COURSE, { storage })).toEqual(s)
  })

  it('returns empty when storage is unavailable (SSR) or the key is absent', () => {
    expect(loadDrillResults(COURSE, {})).toEqual(emptyDrillResults(COURSE))
    const { storage } = fakeStorage()
    expect(loadDrillResults(COURSE, { storage })).toEqual(emptyDrillResults(COURSE))
  })

  it('backs up and resets a corrupt payload', () => {
    const { map, storage } = fakeStorage()
    map.set(storageKey(COURSE), '{not json')
    expect(loadDrillResults(COURSE, { storage, now: () => 42 })).toEqual(emptyDrillResults(COURSE))
    expect(map.get(`${storageKey(COURSE)}:backup:42`)).toBe('{not json')
  })

  it('resets a structurally invalid / version-mismatched envelope', () => {
    const { map, storage } = fakeStorage()
    map.set(storageKey(COURSE), JSON.stringify({ version: 999, courseId: COURSE, drills: {} }))
    expect(loadDrillResults(COURSE, { storage, now: () => 1 })).toEqual(emptyDrillResults(COURSE))
  })

  it('saveDrillResults returns ok:false on a throwing storage (quota) without throwing', () => {
    const storage: StorageLike = {
      getItem: () => null,
      setItem: () => {
        throw new Error('quota')
      },
      removeItem: () => {},
    }
    expect(saveDrillResults(emptyDrillResults(COURSE), { storage }).ok).toBe(false)
  })
})
