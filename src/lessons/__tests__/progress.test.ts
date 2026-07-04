import { describe, expect, it } from 'vitest'
import {
  emptyProgress,
  loadProgress,
  progressReducer,
  saveProgress,
  storageKey,
} from '../progress'
import { PROGRESS_VERSION } from '../schema'
import type { Progress } from '../schema'
import type { CheckpointAttempt, CompletionCourse, StorageLike } from '../progress'

// ---------------------------------------------------------------------------
// Fakes: a Map-backed StorageLike + a fixed clock so the whole module is
// node-testable without jsdom (none installed). See KTD-5/KTD-7.
// ---------------------------------------------------------------------------

function fakeStorage(initial?: Record<string, string>): StorageLike & { map: Map<string, string> } {
  const map = new Map<string, string>(Object.entries(initial ?? {}))
  return {
    map,
    getItem: (k) => (map.has(k) ? (map.get(k) as string) : null),
    setItem: (k, v) => {
      map.set(k, v)
    },
    removeItem: (k) => {
      map.delete(k)
    },
    key: (i) => [...map.keys()][i] ?? null,
    get length() {
      return map.size
    },
  }
}

const FIXED_NOW = 1_700_000_000_000
const now = () => FIXED_NOW

const COURSE_ID = 'basic-keelboat'
const COURSE_VERSION = 1

const attempt = (over: Partial<CheckpointAttempt> = {}): CheckpointAttempt => ({
  selectedId: 'a',
  correctAtTime: 'a',
  correct: true,
  at: FIXED_NOW,
  ...over,
})

// A minimal course descriptor providing the checkpoint ids of a lesson, the
// shape `completeLesson` reads.
const course = {
  id: COURSE_ID,
  version: COURSE_VERSION,
  lessons: [
    { id: 'l1', checkpointIds: ['c1', 'c2'] },
    { id: 'l2', checkpointIds: ['c3'] },
  ],
} satisfies CompletionCourse

function freshProgress(): Progress {
  return emptyProgress(COURSE_ID, COURSE_VERSION)
}

describe('progressReducer', () => {
  it('visitLesson sets in-progress + lastVisitedAt and is idempotent', () => {
    const s0 = Object.freeze(freshProgress())
    const s1 = progressReducer(s0, { type: 'visitLesson', lessonId: 'l1', at: FIXED_NOW })
    expect(s1.lessons.l1.status).toBe('in-progress')
    expect(s1.lessons.l1.lastVisitedAt).toBe(FIXED_NOW)
    // input not mutated
    expect(s0.lessons.l1).toBeUndefined()

    // idempotent on status; bumps lastVisitedAt
    const s2 = progressReducer(s1, { type: 'visitLesson', lessonId: 'l1', at: FIXED_NOW + 5 })
    expect(s2.lessons.l1.status).toBe('in-progress')
    expect(s2.lessons.l1.lastVisitedAt).toBe(FIXED_NOW + 5)
  })

  it('visitLesson does not downgrade a complete lesson', () => {
    let s = freshProgress()
    s = progressReducer(s, { type: 'visitLesson', lessonId: 'l2', at: FIXED_NOW })
    s = progressReducer(s, {
      type: 'recordAttempt',
      lessonId: 'l2',
      checkpointId: 'c3',
      attempt: attempt({ selectedId: 'x', correctAtTime: 'x' }),
    })
    s = progressReducer(s, { type: 'completeLesson', lessonId: 'l2', course })
    expect(s.lessons.l2.status).toBe('complete')

    const after = progressReducer(s, { type: 'visitLesson', lessonId: 'l2', at: FIXED_NOW + 99 })
    expect(after.lessons.l2.status).toBe('complete')
    expect(after.lessons.l2.lastVisitedAt).toBe(FIXED_NOW + 99)
  })

  it('recordAttempt pushes attempts immutably, preserving order + timestamps', () => {
    const s0 = Object.freeze(freshProgress())
    const a1 = attempt({ selectedId: 'a', correct: false, correctAtTime: 'b', at: FIXED_NOW + 1 })
    const a2 = attempt({ selectedId: 'b', correct: true, correctAtTime: 'b', at: FIXED_NOW + 2 })

    const s1 = progressReducer(s0, { type: 'recordAttempt', lessonId: 'l1', checkpointId: 'c1', attempt: a1 })
    const s2 = progressReducer(s1, { type: 'recordAttempt', lessonId: 'l1', checkpointId: 'c1', attempt: a2 })

    const attempts = s2.lessons.l1.checkpoints.c1.attempts
    expect(attempts).toHaveLength(2)
    expect(attempts[0]).toEqual(a1)
    expect(attempts[1]).toEqual(a2)
    expect(attempts[0].at).toBe(FIXED_NOW + 1)
    expect(attempts[1].at).toBe(FIXED_NOW + 2)

    // input + intermediate states untouched
    expect(s0.lessons.l1).toBeUndefined()
    expect(s1.lessons.l1.checkpoints.c1.attempts).toHaveLength(1)
  })

  it('completeLesson marks complete ONLY when every checkpoint has a correct attempt', () => {
    let s = freshProgress()
    // c1 correct, c2 not yet
    s = progressReducer(s, {
      type: 'recordAttempt',
      lessonId: 'l1',
      checkpointId: 'c1',
      attempt: attempt({ correct: true }),
    })
    s = progressReducer(s, {
      type: 'recordAttempt',
      lessonId: 'l1',
      checkpointId: 'c2',
      attempt: attempt({ correct: false }),
    })

    const notYet = progressReducer(s, { type: 'completeLesson', lessonId: 'l1', course })
    expect(notYet.lessons.l1.status).not.toBe('complete')
    expect(notYet.lessons.l1.completedAt).toBeUndefined()

    // now c2 gets a correct attempt
    s = progressReducer(s, {
      type: 'recordAttempt',
      lessonId: 'l1',
      checkpointId: 'c2',
      attempt: attempt({ correct: true, at: FIXED_NOW + 10 }),
    })
    const done = progressReducer(s, { type: 'completeLesson', lessonId: 'l1', course })
    expect(done.lessons.l1.status).toBe('complete')
    expect(done.lessons.l1.completedAt).toBe(FIXED_NOW + 10)
  })

  it('completeLesson derives from correct===true, not from answered count', () => {
    let s = freshProgress()
    // both checkpoints answered, but neither correct
    s = progressReducer(s, {
      type: 'recordAttempt',
      lessonId: 'l1',
      checkpointId: 'c1',
      attempt: attempt({ correct: false }),
    })
    s = progressReducer(s, {
      type: 'recordAttempt',
      lessonId: 'l1',
      checkpointId: 'c2',
      attempt: attempt({ correct: false }),
    })
    const s2 = progressReducer(s, { type: 'completeLesson', lessonId: 'l1', course })
    expect(s2.lessons.l1.status).not.toBe('complete')
  })

  it('does not mutate a frozen input on completeLesson', () => {
    let s = freshProgress()
    s = progressReducer(s, {
      type: 'recordAttempt',
      lessonId: 'l2',
      checkpointId: 'c3',
      attempt: attempt({ correct: true }),
    })
    const frozen = Object.freeze(s)
    Object.freeze(frozen.lessons)
    Object.freeze(frozen.lessons.l2)
    const out = progressReducer(frozen, { type: 'completeLesson', lessonId: 'l2', course })
    expect(out).not.toBe(frozen)
    expect(out.lessons.l2.status).toBe('complete')
    // original status unchanged
    expect(frozen.lessons.l2.status).not.toBe('complete')
  })

  it('unknown action returns the same state unchanged', () => {
    const s0 = Object.freeze(freshProgress())
    // @ts-expect-error exercising the unknown-action branch
    const s1 = progressReducer(s0, { type: 'nope' })
    expect(s1).toBe(s0)
  })
})

describe('storageKey / emptyProgress', () => {
  it('namespaces the storage key by course id', () => {
    expect(storageKey('basic-keelboat')).toBe('first-tack:progress:basic-keelboat')
  })

  it('emptyProgress carries the current version + empty lessons', () => {
    const p = emptyProgress(COURSE_ID, COURSE_VERSION)
    expect(p).toEqual({
      version: PROGRESS_VERSION,
      courseId: COURSE_ID,
      courseVersion: COURSE_VERSION,
      lessons: {},
    })
  })
})

describe('loadProgress', () => {
  it('absent key → emptyProgress', () => {
    const storage = fakeStorage()
    const p = loadProgress(COURSE_ID, COURSE_VERSION, { storage, now })
    expect(p).toEqual(emptyProgress(COURSE_ID, COURSE_VERSION))
  })

  it('round-trips a saved envelope', () => {
    const storage = fakeStorage()
    let p = emptyProgress(COURSE_ID, COURSE_VERSION)
    p = progressReducer(p, { type: 'visitLesson', lessonId: 'l1', at: FIXED_NOW })
    saveProgress(p, { storage, now })
    const loaded = loadProgress(COURSE_ID, COURSE_VERSION, { storage, now })
    expect(loaded).toEqual(p)
  })

  it('corrupt JSON → emptyProgress AND a backup key is written, no throw', () => {
    const key = storageKey(COURSE_ID)
    const storage = fakeStorage({ [key]: '{not valid json' })
    const p = loadProgress(COURSE_ID, COURSE_VERSION, { storage, now })
    expect(p).toEqual(emptyProgress(COURSE_ID, COURSE_VERSION))
    const backupKeys = [...storage.map.keys()].filter((k) => k.includes(':backup:'))
    expect(backupKeys).toHaveLength(1)
    expect(storage.map.get(backupKeys[0])).toBe('{not valid json')
  })

  it('caps corrupt-load backups to the most recent 3 payloads', () => {
    const key = storageKey(COURSE_ID)
    const storage = fakeStorage({ [key]: '{broken payload 0' })

    for (let i = 1; i <= 5; i++) {
      loadProgress(COURSE_ID, COURSE_VERSION, { storage, now: () => FIXED_NOW + i })
      storage.map.set(key, `{broken payload ${i}`)
    }

    const backupKeys = [...storage.map.keys()].filter((k) => k.includes(':backup:')).sort()
    expect(backupKeys).toEqual([
      `${key}:backup:${FIXED_NOW + 3}`,
      `${key}:backup:${FIXED_NOW + 4}`,
      `${key}:backup:${FIXED_NOW + 5}`,
    ])
  })

  it('version mismatch → emptyProgress + backup written (migration seam)', () => {
    const key = storageKey(COURSE_ID)
    const raw = JSON.stringify({
      version: 999,
      courseId: COURSE_ID,
      courseVersion: COURSE_VERSION,
      lessons: { l1: { status: 'complete', lastVisitedAt: 1, checkpoints: {} } },
    })
    const storage = fakeStorage({ [key]: raw })
    const p = loadProgress(COURSE_ID, COURSE_VERSION, { storage, now })
    expect(p).toEqual(emptyProgress(COURSE_ID, COURSE_VERSION))
    const backupKeys = [...storage.map.keys()].filter((k) => k.includes(':backup:'))
    expect(backupKeys).toHaveLength(1)
    expect(storage.map.get(backupKeys[0])).toBe(raw)
  })

  it('SSR path: no window + no injected storage → emptyProgress, no access', () => {
    // No `storage` in env and (in node) no `window` → must not throw, returns default.
    expect(typeof window).toBe('undefined')
    const p = loadProgress(COURSE_ID, COURSE_VERSION, {})
    expect(p).toEqual(emptyProgress(COURSE_ID, COURSE_VERSION))
  })

  it('ID-STABILITY: progress keyed by lesson id survives lesson reordering', () => {
    const storage = fakeStorage()
    let p = emptyProgress(COURSE_ID, COURSE_VERSION)
    // Save per-id progress while lessons are in order [l1, l2, l3].
    p = progressReducer(p, { type: 'visitLesson', lessonId: 'l1', at: FIXED_NOW })
    p = progressReducer(p, { type: 'visitLesson', lessonId: 'l3', at: FIXED_NOW + 2 })
    p = progressReducer(p, {
      type: 'recordAttempt',
      lessonId: 'l3',
      checkpointId: 'cX',
      attempt: attempt({ correct: true }),
    })
    saveProgress(p, { storage, now })

    // "Reorder" is a no-op on storage because progress is keyed by id, not
    // position: load returns the same per-id records regardless of array order.
    const loaded = loadProgress(COURSE_ID, COURSE_VERSION, { storage, now })
    expect(loaded.lessons.l1.lastVisitedAt).toBe(FIXED_NOW)
    expect(loaded.lessons.l3.lastVisitedAt).toBe(FIXED_NOW + 2)
    expect(loaded.lessons.l3.checkpoints.cX.attempts[0].correct).toBe(true)
    expect(loaded.lessons.l2).toBeUndefined()
  })

  it('getItem throws → emptyProgress, no throw', () => {
    const throwing: StorageLike = {
      getItem: () => {
        throw new DOMException('blocked', 'SecurityError')
      },
      setItem: () => {},
      removeItem: () => {},
    }
    expect(() => loadProgress(COURSE_ID, COURSE_VERSION, { storage: throwing, now })).not.toThrow()
    expect(loadProgress(COURSE_ID, COURSE_VERSION, { storage: throwing, now })).toEqual(
      emptyProgress(COURSE_ID, COURSE_VERSION),
    )
  })

  it('stale courseVersion (content rewritten) → backup + reset, even at the current schema version', () => {
    const key = storageKey(COURSE_ID)
    const raw = JSON.stringify({
      version: PROGRESS_VERSION,
      courseId: COURSE_ID,
      courseVersion: 1,
      lessons: { l1: { status: 'complete', lastVisitedAt: 1, checkpoints: {} } },
    })
    const storage = fakeStorage({ [key]: raw })
    // Load against a BUMPED courseVersion (2): the documented reset lever must fire.
    const p = loadProgress(COURSE_ID, 2, { storage, now })
    expect(p).toEqual(emptyProgress(COURSE_ID, 2))
    expect([...storage.map.keys()].some((k) => k.includes(':backup:'))).toBe(true)
  })

  it('structurally corrupt but version-1 payload → backup + reset, never reaches the reducer', () => {
    const key = storageKey(COURSE_ID)
    const raw = JSON.stringify({ version: PROGRESS_VERSION, courseId: COURSE_ID, courseVersion: COURSE_VERSION })
    const storage = fakeStorage({ [key]: raw }) // no `lessons` key
    const p = loadProgress(COURSE_ID, COURSE_VERSION, { storage, now })
    expect(p).toEqual(emptyProgress(COURSE_ID, COURSE_VERSION))
    expect([...storage.map.keys()].some((k) => k.includes(':backup:'))).toBe(true)
  })
})

describe('saveProgress', () => {
  it('returns { ok: true } and writes the envelope on success', () => {
    const storage = fakeStorage()
    const p = emptyProgress(COURSE_ID, COURSE_VERSION)
    const res = saveProgress(p, { storage, now })
    expect(res).toEqual({ ok: true })
    expect(storage.map.get(storageKey(COURSE_ID))).toBe(JSON.stringify(p))
  })

  it('quota: setItem throws → { ok: false }, no throw', () => {
    const throwing: StorageLike = {
      getItem: () => null,
      setItem: () => {
        throw new DOMException('quota exceeded', 'QuotaExceededError')
      },
      removeItem: () => {},
    }
    const p = emptyProgress(COURSE_ID, COURSE_VERSION)
    expect(() => saveProgress(p, { storage: throwing, now })).not.toThrow()
    expect(saveProgress(p, { storage: throwing, now })).toEqual({ ok: false })
  })

  it('SSR path: no window + no injected storage → { ok: false }, no access', () => {
    expect(typeof window).toBe('undefined')
    const res = saveProgress(emptyProgress(COURSE_ID, COURSE_VERSION), {})
    expect(res).toEqual({ ok: false })
  })

  it('merge-on-write preserves attempts written from another stale tab snapshot', () => {
    const storage = fakeStorage()
    let tabA = emptyProgress(COURSE_ID, COURSE_VERSION)
    let tabB = emptyProgress(COURSE_ID, COURSE_VERSION)

    tabA = progressReducer(tabA, {
      type: 'recordAttempt',
      lessonId: 'l1',
      checkpointId: 'c1',
      attempt: attempt({ selectedId: 'a', correct: false, at: FIXED_NOW + 1 }),
    })
    expect(saveProgress(tabA, { storage, now }).ok).toBe(true)

    tabB = progressReducer(tabB, {
      type: 'recordAttempt',
      lessonId: 'l2',
      checkpointId: 'c3',
      attempt: attempt({ selectedId: 'b', correct: true, at: FIXED_NOW + 2 }),
    })
    expect(saveProgress(tabB, { storage, now }).ok).toBe(true)

    const loaded = loadProgress(COURSE_ID, COURSE_VERSION, { storage, now })
    expect(loaded.lessons.l1.checkpoints.c1.attempts.map((a) => a.selectedId)).toEqual(['a'])
    expect(loaded.lessons.l2.checkpoints.c3.attempts.map((a) => a.selectedId)).toEqual(['b'])
  })

  it('merge-on-write dedupes same-checkpoint attempts by timestamp with first persisted write winning', () => {
    const storage = fakeStorage()
    let tabA = emptyProgress(COURSE_ID, COURSE_VERSION)
    let tabB = emptyProgress(COURSE_ID, COURSE_VERSION)

    tabA = progressReducer(tabA, {
      type: 'recordAttempt',
      lessonId: 'l1',
      checkpointId: 'c1',
      attempt: attempt({ selectedId: 'first', correct: false, at: FIXED_NOW + 1 }),
    })
    saveProgress(tabA, { storage, now })

    tabB = progressReducer(tabB, {
      type: 'recordAttempt',
      lessonId: 'l1',
      checkpointId: 'c1',
      attempt: attempt({ selectedId: 'second', correct: true, at: FIXED_NOW + 1 }),
    })
    saveProgress(tabB, { storage, now })

    const attempts = loadProgress(COURSE_ID, COURSE_VERSION, { storage, now }).lessons.l1.checkpoints.c1.attempts
    expect(attempts).toHaveLength(1)
    expect(attempts[0].selectedId).toBe('first')
  })

  it('merge-on-write does not let a stale in-progress snapshot downgrade a complete lesson', () => {
    const storage = fakeStorage()
    let complete = emptyProgress(COURSE_ID, COURSE_VERSION)
    let stale = emptyProgress(COURSE_ID, COURSE_VERSION)

    complete = progressReducer(complete, { type: 'visitLesson', lessonId: 'l2', at: FIXED_NOW })
    complete = progressReducer(complete, {
      type: 'recordAttempt',
      lessonId: 'l2',
      checkpointId: 'c3',
      attempt: attempt({ correct: true, at: FIXED_NOW + 5 }),
    })
    complete = progressReducer(complete, { type: 'completeLesson', lessonId: 'l2', course })
    saveProgress(complete, { storage, now })

    stale = progressReducer(stale, { type: 'visitLesson', lessonId: 'l2', at: FIXED_NOW + 20 })
    saveProgress(stale, { storage, now })

    const loaded = loadProgress(COURSE_ID, COURSE_VERSION, { storage, now })
    expect(loaded.lessons.l2.status).toBe('complete')
    expect(loaded.lessons.l2.completedAt).toBe(FIXED_NOW + 5)
    expect(loaded.lessons.l2.lastVisitedAt).toBe(FIXED_NOW + 20)
  })
})

describe('deep validation of persisted records (MCR-465)', () => {
  const envelope = (lessons: Record<string, unknown>) =>
    JSON.stringify({ version: PROGRESS_VERSION, courseId: COURSE_ID, courseVersion: COURSE_VERSION, lessons })

  it('drops a lesson record lacking `checkpoints`, keeps healthy siblings — reducer survives', () => {
    const good = { status: 'in-progress', lastVisitedAt: 1, checkpoints: {} }
    const storage = fakeStorage({
      [storageKey(COURSE_ID)]: envelope({ bad: { status: 'in-progress', lastVisitedAt: 1 }, good }),
    })
    const p = loadProgress(COURSE_ID, COURSE_VERSION, { storage, now })
    expect(p.lessons.bad).toBeUndefined()
    expect(p.lessons.good).toEqual(good)
    // The probe: recordAttempt reads lesson.checkpoints[id] — must not throw post-load.
    expect(() =>
      progressReducer(p, { type: 'recordAttempt', lessonId: 'bad', checkpointId: 'c1', attempt: attempt() }),
    ).not.toThrow()
  })

  it('drops non-object / wrong-typed lesson records (null, string, bad status)', () => {
    const storage = fakeStorage({
      [storageKey(COURSE_ID)]: envelope({
        a: null,
        b: 'zap',
        c: { status: 42, lastVisitedAt: 1, checkpoints: {} },
        d: { status: 'complete', lastVisitedAt: 'later', checkpoints: {} },
      }),
    })
    const p = loadProgress(COURSE_ID, COURSE_VERSION, { storage, now })
    expect(p.lessons).toEqual({})
  })

  it('drops a checkpoint whose attempts is not an array — completeLesson survives', () => {
    const storage = fakeStorage({
      [storageKey(COURSE_ID)]: envelope({
        l1: {
          status: 'in-progress',
          lastVisitedAt: 1,
          checkpoints: { c1: { attempts: 'zap' }, c2: { attempts: [attempt()] } },
        },
      }),
    })
    const p = loadProgress(COURSE_ID, COURSE_VERSION, { storage, now })
    expect(p.lessons.l1.checkpoints.c1).toBeUndefined()
    expect(p.lessons.l1.checkpoints.c2.attempts).toHaveLength(1)
    // completeLesson runs cp.attempts.filter — must not throw post-load.
    expect(() => progressReducer(p, { type: 'completeLesson', lessonId: 'l1', course })).not.toThrow()
  })

  it('drops attempts entries that are not well-formed attempt objects', () => {
    const storage = fakeStorage({
      [storageKey(COURSE_ID)]: envelope({
        l1: {
          status: 'in-progress',
          lastVisitedAt: 1,
          checkpoints: { c1: { attempts: [null, { correct: 'yes' }, attempt()] } },
        },
      }),
    })
    const p = loadProgress(COURSE_ID, COURSE_VERSION, { storage, now })
    expect(p.lessons.l1.checkpoints.c1).toBeUndefined()
  })
})
