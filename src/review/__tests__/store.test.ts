import { describe, expect, it } from 'vitest'
import {
  emptyReviewCards,
  loadReviewCards,
  reviewStoreReducer,
  saveReviewCards,
  storageKey,
  type ReviewInput,
  type StorageLike,
} from '../store'
import { INCIDENT_RING, MAX_REVIEW_CARDS, REVIEW_VERSION } from '../schema'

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

const drillInput = (over: Partial<ReviewInput> = {}): ReviewInput => ({
  cardKey: 'drill:hold-close-hauled',
  source: { kind: 'drill', drillId: 'd-hold-close-haul', subSkill: 'hold-close-hauled', gap: 'drifted-to-no-go' },
  subSkill: 'hold-close-hauled',
  incident: { id: 'a1', at: 1000 },
  ...over,
})

const record = (s: ReturnType<typeof emptyReviewCards>, input: ReviewInput) =>
  reviewStoreReducer(s, { type: 'recordMistake', input })

describe('reviewStoreReducer', () => {
  it('creates a fresh candidate on first record', () => {
    const s = record(emptyReviewCards(COURSE), drillInput())
    const card = s.cards['drill:hold-close-hauled']
    expect(card.occurrences).toBe(1)
    expect(card.firstAt).toBe(1000)
    expect(card.lastAt).toBe(1000)
    expect(card.incidents).toEqual([{ id: 'a1', at: 1000 }])
  })

  it('increments occurrences + appends an incident on a NEW incident id (same cardKey)', () => {
    let s = record(emptyReviewCards(COURSE), drillInput({ incident: { id: 'a1', at: 1000 } }))
    s = record(s, drillInput({ incident: { id: 'a2', at: 2000 } }))
    const card = s.cards['drill:hold-close-hauled']
    expect(card.occurrences).toBe(2)
    expect(card.firstAt).toBe(1000)
    expect(card.lastAt).toBe(2000)
    expect(card.incidents).toHaveLength(2)
  })

  it('is idempotent across reloads: a REPEAT incident id is a no-op', () => {
    let s = record(emptyReviewCards(COURSE), drillInput({ incident: { id: 'a1', at: 1000 } }))
    s = record(s, drillInput({ incident: { id: 'a1', at: 1000 } })) // StrictMode / replay
    const card = s.cards['drill:hold-close-hauled']
    expect(card.occurrences).toBe(1)
    expect(card.incidents).toHaveLength(1)
  })

  it('keeps distinct cardKeys as separate candidates', () => {
    let s = record(emptyReviewCards(COURSE), drillInput())
    s = record(s, {
      cardKey: 'sim:pinching',
      source: { kind: 'sim', mistakeKind: 'pinching' },
      incident: { id: 'pinching@12', at: 1200 },
    })
    expect(Object.keys(s.cards)).toHaveLength(2)
  })

  it('caps the incidents ring at INCIDENT_RING while occurrences keeps counting', () => {
    let s = emptyReviewCards(COURSE)
    const n = INCIDENT_RING + 5
    for (let i = 0; i < n; i++) s = record(s, drillInput({ incident: { id: `a${i}`, at: i } }))
    const card = s.cards['drill:hold-close-hauled']
    expect(card.occurrences).toBe(n)
    expect(card.incidents).toHaveLength(INCIDENT_RING)
    expect(card.incidents[0].id).toBe('a5') // oldest 5 dropped
    expect(card.incidents[card.incidents.length - 1].id).toBe(`a${n - 1}`)
  })

  it('evicts the least-entrenched card (fewest occurrences, tie → oldest lastAt) at the cap', () => {
    let s = emptyReviewCards(COURSE)
    // Fill to the cap, each with 2 occurrences, increasing lastAt.
    for (let i = 0; i < MAX_REVIEW_CARDS; i++) {
      const key = `drill:k${i}`
      s = record(s, drillInput({ cardKey: key, incident: { id: `${i}-a`, at: i * 10 } }))
      s = record(s, drillInput({ cardKey: key, incident: { id: `${i}-b`, at: i * 10 + 1 } }))
    }
    // A brand-new card with 1 occurrence pushes over the cap; the new card itself is the
    // least-entrenched (fewest occurrences) and is evicted, leaving the established ones.
    const over = record(s, drillInput({ cardKey: 'drill:fresh', incident: { id: 'fresh-a', at: 999999 } }))
    expect(Object.keys(over.cards)).toHaveLength(MAX_REVIEW_CARDS)
    expect(over.cards['drill:fresh']).toBeUndefined()
    expect(over.cards['drill:k0']).toBeDefined() // high-occurrence card survives
  })

  it('on an all-tie cap (every card occurrences=1), evicts the oldest lastAt', () => {
    let s = emptyReviewCards(COURSE)
    for (let i = 0; i < MAX_REVIEW_CARDS; i++) {
      s = record(s, drillInput({ cardKey: `drill:k${i}`, incident: { id: `${i}`, at: i * 10 } }))
    }
    // k0 has the oldest lastAt; a fresh card (newest lastAt) pushes over the cap → k0 evicted.
    const over = record(s, drillInput({ cardKey: 'drill:fresh', incident: { id: 'fresh', at: 10_000_000 } }))
    expect(Object.keys(over.cards)).toHaveLength(MAX_REVIEW_CARDS)
    expect(over.cards['drill:k0']).toBeUndefined()
    expect(over.cards['drill:fresh']).toBeDefined()
  })

  it('never mutates its input', () => {
    const start = Object.freeze(emptyReviewCards(COURSE))
    expect(() => record(start, drillInput())).not.toThrow()
    expect(Object.keys(start.cards)).toHaveLength(0)
  })
})

describe('loadReviewCards / saveReviewCards', () => {
  it('round-trips a saved payload', () => {
    const { storage } = fakeStorage()
    const s = record(emptyReviewCards(COURSE), drillInput())
    expect(saveReviewCards(s, { storage }).ok).toBe(true)
    expect(loadReviewCards(COURSE, { storage })).toEqual(s)
  })

  it('returns empty on SSR (no storage) or an absent key', () => {
    expect(loadReviewCards(COURSE, {})).toEqual(emptyReviewCards(COURSE))
    const { storage } = fakeStorage()
    expect(loadReviewCards(COURSE, { storage })).toEqual(emptyReviewCards(COURSE))
  })

  it('backs up and resets a corrupt payload', () => {
    const { map, storage } = fakeStorage()
    map.set(storageKey(COURSE), '{not json')
    expect(loadReviewCards(COURSE, { storage, now: () => 42 })).toEqual(emptyReviewCards(COURSE))
    expect(map.get(`${storageKey(COURSE)}:backup:42`)).toBe('{not json')
  })

  it('resets a version-mismatched / structurally invalid envelope', () => {
    const { map, storage } = fakeStorage()
    map.set(storageKey(COURSE), JSON.stringify({ version: 999, courseId: COURSE, cards: {} }))
    expect(loadReviewCards(COURSE, { storage, now: () => 1 })).toEqual(emptyReviewCards(COURSE))
  })

  it('saveReviewCards returns ok:false on a throwing storage (quota) without throwing', () => {
    const storage: StorageLike = {
      getItem: () => null,
      setItem: () => {
        throw new Error('quota')
      },
      removeItem: () => {},
    }
    expect(saveReviewCards(emptyReviewCards(COURSE), { storage }).ok).toBe(false)
  })
})

describe('deep validation of persisted records (MCR-465)', () => {
  const envelope = (cards: Record<string, unknown>) =>
    JSON.stringify({ version: REVIEW_VERSION, courseId: COURSE, cards })

  it('drops a card missing `incidents` (the sim-freeze probe) on load — reducer survives', () => {
    const { storage } = fakeStorage()
    storage.setItem(storageKey(COURSE), envelope({ 'sim:pinching': {} }))
    const loaded = loadReviewCards(COURSE, { storage })
    expect(loaded.cards['sim:pinching']).toBeUndefined()
    expect(() =>
      reviewStoreReducer(loaded, {
        type: 'recordMistake',
        input: drillInput({ cardKey: 'sim:pinching', incident: { id: 'pinching@1', at: 5 } }),
      }),
    ).not.toThrow()
  })

  it('drops cards with malformed incidents / counters, keeps healthy siblings', () => {
    const healthy = {
      cardKey: 'drill:hold-close-hauled',
      source: { kind: 'drill', drillId: 'd', subSkill: 'hold-close-hauled', gap: 'drifted-to-no-go' },
      occurrences: 1,
      firstAt: 1000,
      lastAt: 1000,
      incidents: [{ id: 'a1', at: 1000 }],
    }
    const { storage } = fakeStorage()
    storage.setItem(
      storageKey(COURSE),
      envelope({
        'bad-incidents': { ...healthy, cardKey: 'bad-incidents', incidents: 'zap' },
        'bad-entries': { ...healthy, cardKey: 'bad-entries', incidents: [null, { id: 7 }] },
        'bad-counts': { ...healthy, cardKey: 'bad-counts', occurrences: 'many' },
        'drill:hold-close-hauled': healthy,
      }),
    )
    const loaded = loadReviewCards(COURSE, { storage })
    expect(Object.keys(loaded.cards)).toEqual(['drill:hold-close-hauled'])
    expect(loaded.cards['drill:hold-close-hauled']).toEqual(healthy)
  })
})
