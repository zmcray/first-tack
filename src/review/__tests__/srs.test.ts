import { describe, expect, it } from 'vitest'
import type { ReviewCardCandidate } from '../schema'
import type { StorageLike } from '../srs'
import {
  buildReviewQueue,
  emptySrsSchedule,
  genreForCandidate,
  loadSrsSchedule,
  MAX_DAILY_REVIEWS,
  saveSrsSchedule,
  srsReducer,
  srsStorageKey,
} from '../srs'

const COURSE = 'first-tack-v1'
const DAY = 24 * 60 * 60 * 1000
const NOW = Date.UTC(2026, 5, 27, 12)

const fakeStorage = () => {
  const map = new Map<string, string>()
  const storage: StorageLike = {
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => void map.set(k, v),
    removeItem: (k) => void map.delete(k),
  }
  return { map, storage }
}

const candidate = (over: Partial<ReviewCardCandidate> = {}): ReviewCardCandidate => ({
  cardKey: 'checkpoint:l-01:cp-wind',
  source: { kind: 'checkpoint', lessonId: 'l-01', checkpointId: 'cp-wind', optionId: 'lee' },
  occurrences: 1,
  firstAt: NOW - 3 * DAY,
  lastAt: NOW - DAY,
  incidents: [{ id: 'i1', at: NOW - DAY }],
  ...over,
})

const review = (
  rating: 'again' | 'hard' | 'good' | 'easy',
  over: Partial<Parameters<typeof srsReducer>[1]> = {},
) =>
  srsReducer(emptySrsSchedule(COURSE), {
    type: 'reviewCard',
    cardKey: 'checkpoint:l-01:cp-wind',
    rating,
    at: NOW,
    ...over,
  })

const reviewCards = (cards: readonly ReviewCardCandidate[]) => ({
  version: 1,
  courseId: COURSE,
  cards: Object.fromEntries(cards.map((c) => [c.cardKey, c])),
})

describe('srsReducer', () => {
  it('creates a scheduled card on first good review', () => {
    const s = review('good')
    const card = s.cards['checkpoint:l-01:cp-wind']

    expect(card.cardKey).toBe('checkpoint:l-01:cp-wind')
    expect(card.reviewCount).toBe(1)
    expect(card.lapseCount).toBe(0)
    expect(card.lastReviewedAt).toBe(NOW)
    expect(card.dueAt).toBeGreaterThan(NOW)
    expect(card.stability).toBeGreaterThan(0)
    expect(card.difficulty).toBeGreaterThanOrEqual(1)
    expect(card.lastRating).toBe('good')
    expect(card.ratingCounts).toEqual({ again: 0, hard: 0, good: 1, easy: 0 })
  })

  it('orders first-review intervals by rating: easy > good > hard > again', () => {
    const again = review('again').cards['checkpoint:l-01:cp-wind'].dueAt
    const hard = review('hard').cards['checkpoint:l-01:cp-wind'].dueAt
    const good = review('good').cards['checkpoint:l-01:cp-wind'].dueAt
    const easy = review('easy').cards['checkpoint:l-01:cp-wind'].dueAt

    expect(hard).toBeGreaterThan(again)
    expect(good).toBeGreaterThan(hard)
    expect(easy).toBeGreaterThan(good)
  })

  it('applies a soft lapse penalty without erasing review history', () => {
    let s = review('easy')
    const before = s.cards['checkpoint:l-01:cp-wind']

    s = srsReducer(s, {
      type: 'reviewCard',
      cardKey: before.cardKey,
      rating: 'again',
      at: NOW + 10 * DAY,
    })
    const after = s.cards[before.cardKey]

    expect(after.reviewCount).toBe(2)
    expect(after.lapseCount).toBe(1)
    expect(after.ratingCounts).toEqual({ again: 1, hard: 0, good: 0, easy: 1 })
    expect(after.stability).toBeGreaterThan(0)
    expect(after.stability).toBeLessThan(before.stability)
    expect(after.dueAt).toBeLessThan(NOW + 11 * DAY)
  })

  it('tracks elapsed days between reviews and never mutates input', () => {
    const start = Object.freeze(review('good'))
    const out = srsReducer(start, {
      type: 'reviewCard',
      cardKey: 'checkpoint:l-01:cp-wind',
      rating: 'good',
      at: NOW + 3 * DAY,
    })

    expect(out.cards['checkpoint:l-01:cp-wind'].elapsedDays).toBe(3)
    expect(start.cards['checkpoint:l-01:cp-wind'].reviewCount).toBe(1)
  })
})

describe('buildReviewQueue', () => {
  it('derives card genre from producer source kind', () => {
    expect(genreForCandidate(candidate({ source: { kind: 'checkpoint', lessonId: 'l', checkpointId: 'c' } }))).toBe(
      'atomic',
    )
    expect(
      genreForCandidate(
        candidate({
          cardKey: 'drill:hold-close-hauled',
          source: { kind: 'drill', drillId: 'd-hold', subSkill: 'hold-close-hauled', gap: 'drifted-to-no-go' },
        }),
      ),
    ).toBe('scenario')
    expect(genreForCandidate(candidate({ cardKey: 'sim:pinching', source: { kind: 'sim', mistakeKind: 'pinching' } }))).toBe(
      'scenario',
    )
  })

  it('returns due scheduled cards before new candidates', () => {
    const dueCandidate = candidate({ cardKey: 'checkpoint:l-01:due', occurrences: 1 })
    const newCandidate = candidate({ cardKey: 'checkpoint:l-01:new', occurrences: 10 })
    let schedule = emptySrsSchedule(COURSE)
    schedule = srsReducer(schedule, {
      type: 'reviewCard',
      cardKey: dueCandidate.cardKey,
      rating: 'good',
      at: NOW - 7 * DAY,
    })

    const queue = buildReviewQueue(reviewCards([newCandidate, dueCandidate]), schedule, { now: NOW })

    expect(queue.map((item) => item.status)).toEqual(['due', 'new'])
    expect(queue.map((item) => item.cardKey)).toEqual([dueCandidate.cardKey, newCandidate.cardKey])
  })

  it('caps the daily queue and favors recurring new mistakes deterministically', () => {
    const cards = Array.from({ length: MAX_DAILY_REVIEWS + 5 }, (_, i) =>
      candidate({
        cardKey: `checkpoint:l-01:c${String(i).padStart(2, '0')}`,
        occurrences: i % 2 === 0 ? 2 : 1,
        lastAt: NOW + i,
        incidents: [{ id: `i${i}`, at: NOW + i }],
      }),
    )

    const queue = buildReviewQueue(reviewCards(cards), emptySrsSchedule(COURSE), { now: NOW })

    expect(queue).toHaveLength(MAX_DAILY_REVIEWS)
    expect(queue[0].cardKey).toBe('checkpoint:l-01:c24')
    expect(queue.every((item) => item.status === 'new')).toBe(true)
  })

  it('ignores orphaned scheduled cards that no longer have a candidate', () => {
    const schedule = review('good')
    const queue = buildReviewQueue(reviewCards([]), schedule, { now: NOW + 30 * DAY })

    expect(queue).toEqual([])
  })
})

describe('loadSrsSchedule / saveSrsSchedule', () => {
  it('round-trips a saved schedule', () => {
    const { storage } = fakeStorage()
    const s = review('good')

    expect(saveSrsSchedule(s, { storage }).ok).toBe(true)
    expect(loadSrsSchedule(COURSE, { storage })).toEqual(s)
  })

  it('returns empty on SSR or an absent key', () => {
    expect(loadSrsSchedule(COURSE, {})).toEqual(emptySrsSchedule(COURSE))
    const { storage } = fakeStorage()
    expect(loadSrsSchedule(COURSE, { storage })).toEqual(emptySrsSchedule(COURSE))
  })

  it('backs up and resets corrupt or version-mismatched payloads', () => {
    const { map, storage } = fakeStorage()
    map.set(srsStorageKey(COURSE), '{bad json')

    expect(loadSrsSchedule(COURSE, { storage, now: () => 42 })).toEqual(emptySrsSchedule(COURSE))
    expect(map.get(`${srsStorageKey(COURSE)}:backup:42`)).toBe('{bad json')

    map.set(srsStorageKey(COURSE), JSON.stringify({ version: 999, courseId: COURSE, cards: {} }))
    expect(loadSrsSchedule(COURSE, { storage, now: () => 43 })).toEqual(emptySrsSchedule(COURSE))
    expect(map.get(`${srsStorageKey(COURSE)}:backup:43`)).toContain('"version":999')
  })

  it('saveSrsSchedule returns ok:false on throwing storage without throwing', () => {
    const storage: StorageLike = {
      getItem: () => null,
      setItem: () => {
        throw new Error('quota')
      },
      removeItem: () => {},
    }

    expect(saveSrsSchedule(emptySrsSchedule(COURSE), { storage }).ok).toBe(false)
  })
})
