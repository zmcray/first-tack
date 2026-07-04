import { describe, expect, it } from 'vitest'
import {
  drillResultsReducer,
  DRILLS_VERSION,
  emptyDrillResults,
  loadDrillResults,
  RESULTS_PER_DRILL,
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

  it('caps per-drill history at RESULTS_PER_DRILL, dropping the oldest', () => {
    let s = emptyDrillResults(COURSE)
    for (let i = 0; i < RESULTS_PER_DRILL + 5; i++) {
      s = drillResultsReducer(s, { type: 'recordResult', result: result({ attemptId: `a${i}`, at: i }) })
    }
    const kept = s.drills['d-hold-close-haul']
    expect(kept).toHaveLength(RESULTS_PER_DRILL)
    expect(kept[0].attemptId).toBe('a5') // first 5 dropped
    expect(kept[kept.length - 1].attemptId).toBe(`a${RESULTS_PER_DRILL + 4}`)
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

  it('merge-on-write preserves attempts written from another stale tab snapshot', () => {
    const { storage } = fakeStorage()
    let tabA = emptyDrillResults(COURSE)
    let tabB = emptyDrillResults(COURSE)

    tabA = drillResultsReducer(tabA, { type: 'recordResult', result: result({ attemptId: 'a1', at: 1 }) })
    expect(saveDrillResults(tabA, { storage }).ok).toBe(true)

    tabB = drillResultsReducer(tabB, { type: 'recordResult', result: result({ attemptId: 'a2', at: 2 }) })
    expect(saveDrillResults(tabB, { storage }).ok).toBe(true)

    const loaded = loadDrillResults(COURSE, { storage })
    expect(loaded.drills['d-hold-close-haul'].map((r) => r.attemptId)).toEqual(['a1', 'a2'])
  })

  it('merge-on-write dedupes by attemptId with first persisted write winning', () => {
    const { storage } = fakeStorage()
    let tabA = emptyDrillResults(COURSE)
    let tabB = emptyDrillResults(COURSE)

    tabA = drillResultsReducer(tabA, {
      type: 'recordResult',
      result: result({ attemptId: 'same', passed: true, at: 1 }),
    })
    saveDrillResults(tabA, { storage })

    tabB = drillResultsReducer(tabB, {
      type: 'recordResult',
      result: result({ attemptId: 'same', passed: false, at: 2 }),
    })
    saveDrillResults(tabB, { storage })

    const loaded = loadDrillResults(COURSE, { storage })
    expect(loaded.drills['d-hold-close-haul']).toHaveLength(1)
    expect(loaded.drills['d-hold-close-haul'][0].passed).toBe(true)
  })

  it('merge-on-write applies RESULTS_PER_DRILL after combining stale histories', () => {
    const { storage } = fakeStorage()
    let tabA = emptyDrillResults(COURSE)
    let tabB = emptyDrillResults(COURSE)

    for (let i = 0; i < RESULTS_PER_DRILL; i++) {
      tabA = drillResultsReducer(tabA, { type: 'recordResult', result: result({ attemptId: `a${i}`, at: i }) })
    }
    saveDrillResults(tabA, { storage })

    for (let i = 0; i < 5; i++) {
      tabB = drillResultsReducer(tabB, {
        type: 'recordResult',
        result: result({ attemptId: `b${i}`, at: RESULTS_PER_DRILL + i }),
      })
    }
    saveDrillResults(tabB, { storage })

    const kept = loadDrillResults(COURSE, { storage }).drills['d-hold-close-haul']
    expect(kept).toHaveLength(RESULTS_PER_DRILL)
    expect(kept[0].attemptId).toBe('a5')
    expect(kept[kept.length - 1].attemptId).toBe('b4')
  })
})

describe('deep validation of persisted records (MCR-465)', () => {
  const envelope = (drills: Record<string, unknown>) =>
    JSON.stringify({ version: DRILLS_VERSION, courseId: COURSE, drills })

  it('drops a non-array drill entry on load — reducer survives recording into it', () => {
    const { storage } = fakeStorage()
    storage.setItem(storageKey(COURSE), envelope({ 'd-bad': {}, 'd-ok': [result({ drillId: 'd-ok' })] }))
    const loaded = loadDrillResults(COURSE, { storage })
    expect(loaded.drills['d-bad']).toBeUndefined()
    expect(loaded.drills['d-ok']).toHaveLength(1)
    // The probe: prev.some(r => r.attemptId …) — must not throw post-load.
    expect(() =>
      drillResultsReducer(loaded, { type: 'recordResult', result: result({ drillId: 'd-bad' }) }),
    ).not.toThrow()
  })

  it('drops malformed entries inside a drill list (null / missing attemptId)', () => {
    const { storage } = fakeStorage()
    storage.setItem(storageKey(COURSE), envelope({ 'd-x': [null, { passed: true }, result()] }))
    const loaded = loadDrillResults(COURSE, { storage })
    expect(loaded.drills['d-x']).toEqual([result()])
  })
})
