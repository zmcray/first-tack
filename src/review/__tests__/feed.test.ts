import { describe, expect, it } from 'vitest'
import type { DrillResult } from '../../drills/schema'
import type { Mistake } from '../classifier'
import { createReviewFeed } from '../feed'
import { loadReviewCards, type StorageLike } from '../store'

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

const failedDrill = (over: Partial<DrillResult> = {}): DrillResult => ({
  drillId: 'd-hold-close-haul',
  subSkill: 'hold-close-hauled',
  passed: false,
  simElapsedS: 30,
  gap: 'drifted-to-no-go',
  criteriaVersion: 1,
  attemptId: 'a1',
  at: 1000,
  ...over,
})

const pinching = (episodeStartT: number): Mistake => ({ kind: 'pinching', t: episodeStartT + 2, episodeStartT })

describe('createReviewFeed', () => {
  it('records a failed drill, dedups a re-fed attemptId, increments a distinct attempt', () => {
    const { storage } = fakeStorage()
    const feed = createReviewFeed({ courseId: COURSE, env: { storage, now: () => 5 } })

    expect(feed.recordDrillResult(failedDrill({ attemptId: 'a1' })).ok).toBe(true)
    feed.recordDrillResult(failedDrill({ attemptId: 'a1' })) // replay — no-op
    feed.recordDrillResult(failedDrill({ attemptId: 'a2' })) // new attempt

    const card = loadReviewCards(COURSE, { storage }).cards['drill:hold-close-hauled']
    expect(card.occurrences).toBe(2)
    expect(card.incidents.map((i) => i.id)).toEqual(['a1', 'a2'])
  })

  it('does not record a passed drill', () => {
    const { storage } = fakeStorage()
    const feed = createReviewFeed({ courseId: COURSE, env: { storage } })
    feed.recordDrillResult(failedDrill({ passed: true, gap: undefined }))
    expect(Object.keys(loadReviewCards(COURSE, { storage }).cards)).toHaveLength(0)
  })

  it('records a checkpoint miss with the matched misconception; re-feeding the same attempt is a no-op', () => {
    const { storage } = fakeStorage()
    const feed = createReviewFeed({ courseId: COURSE, env: { storage } })
    const miss = { lessonId: 'l-02', checkpointId: 'cp-wind', optionId: 'opt-b', misconceptionId: 'm-x', at: 99 }
    feed.recordCheckpointMiss(miss)
    feed.recordCheckpointMiss(miss) // same attempt at:99 → no-op
    const card = loadReviewCards(COURSE, { storage }).cards['checkpoint:l-02:cp-wind']
    expect(card.occurrences).toBe(1)
    expect(card.misconceptionId).toBe('m-x')
  })

  it('records a sim mistake keyed by kind; a new episode increments via the injected clock', () => {
    const { storage } = fakeStorage()
    let clock = 1000
    const feed = createReviewFeed({ courseId: COURSE, env: { storage, now: () => clock } })

    feed.recordSimMistake(pinching(10))
    feed.recordSimMistake(pinching(10)) // same episode → no-op
    clock = 2000
    feed.recordSimMistake(pinching(50)) // new episode → increment

    const card = loadReviewCards(COURSE, { storage }).cards['sim:pinching']
    expect(card.occurrences).toBe(2)
    expect(card.incidents.map((i) => i.at)).toEqual([1000, 2000])
  })

  it('does not collide sim incident ids across runs (MCR-487): same episodeStartT in two sessions both count', () => {
    const { storage } = fakeStorage()
    // Session 1: pinching episode starting at sim t=10.
    const feed1 = createReviewFeed({ courseId: COURSE, env: { storage, now: () => 1000 } })
    feed1.recordSimMistake(pinching(10))
    // Session 2 (new feed = new run, sim clock restarted): a DIFFERENT mistake that
    // happens to share the same sim-time episode start must NOT be dropped as a dup.
    const feed2 = createReviewFeed({ courseId: COURSE, env: { storage, now: () => 2000 } })
    feed2.recordSimMistake(pinching(10))

    const card = loadReviewCards(COURSE, { storage }).cards['sim:pinching']
    expect(card.occurrences).toBe(2)
    expect(card.incidents.map((i) => i.at)).toEqual([1000, 2000])
  })

  it('within one run, the same episode is still a no-op across repeated feeds of the same mistake', () => {
    const { storage } = fakeStorage()
    const feed = createReviewFeed({ courseId: COURSE, env: { storage, now: () => 5 } })
    feed.recordSimMistake(pinching(10))
    feed.recordSimMistake(pinching(10))
    expect(loadReviewCards(COURSE, { storage }).cards['sim:pinching'].occurrences).toBe(1)
  })

  it('returns ok:false on a throwing storage without throwing', () => {
    const storage: StorageLike = {
      getItem: () => null,
      setItem: () => {
        throw new Error('quota')
      },
      removeItem: () => {},
    }
    const feed = createReviewFeed({ courseId: COURSE, env: { storage } })
    expect(feed.recordDrillResult(failedDrill()).ok).toBe(false)
  })
})

describe('apply never throws (MCR-465)', () => {
  it('recordSimMistake over a store holding a corrupt card records cleanly', () => {
    const { storage } = fakeStorage()
    storage.setItem(
      `first-tack:review:${COURSE}`,
      JSON.stringify({ version: 1, courseId: COURSE, cards: { 'sim:pinching': {} } }),
    )
    const feed = createReviewFeed({ courseId: COURSE, env: { storage, now: () => 5 } })
    // Pre-fix this threw inside sim.tick → frame() → rAF never re-armed (frozen sim).
    expect(() => feed.recordSimMistake(pinching(1))).not.toThrow()
    expect(loadReviewCards(COURSE, { storage }).cards['sim:pinching'].occurrences).toBe(1)
  })

  it('a throwing pipeline degrades to { ok: false } instead of propagating', () => {
    const { storage } = fakeStorage()
    const boom = () => {
      throw new Error('boom')
    }
    const feed = createReviewFeed({ courseId: COURSE, env: { storage, now: boom } })
    expect(() => feed.recordSimMistake(pinching(1))).not.toThrow()
    expect(feed.recordSimMistake(pinching(1))).toEqual({ ok: false })
  })
})
