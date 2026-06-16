import type { DrillId, DrillResult } from './schema'

/**
 * Drill-result persistence — additive and ISOLATED from the lesson `Progress`
 * store (its own `first-tack:drills:*` key + `DRILLS_VERSION`), so MCR-176/178
 * gain a drill signal with zero risk to the lesson contract. Two halves, both
 * node-testable WITHOUT jsdom, mirroring `lessons/progress.ts`:
 *   - `drillResultsReducer`: a PURE reducer (idempotent per `attemptId`).
 *   - `loadDrillResults` / `saveDrillResults`: thin IO behind an INJECTABLE
 *     storage adapter + clock; SSR/quota/corruption-safe, never throws.
 */

export const DRILLS_VERSION = 1

/** Most-recent attempts kept per drill — bounds localStorage so heavy retrying can't blow quota. */
export const RESULTS_PER_DRILL = 50

export interface StorageLike {
  getItem(key: string): string | null
  setItem(key: string, value: string): void
  removeItem(key: string): void
}

export interface DrillResultsEnv {
  storage?: StorageLike
  now?: () => number
}

export interface DrillResults {
  readonly version: number
  readonly courseId: string
  readonly drills: Readonly<Record<DrillId, readonly DrillResult[]>>
}

export type DrillResultsAction = { type: 'recordResult'; result: DrillResult }

export const emptyDrillResults = (courseId: string): DrillResults => ({
  version: DRILLS_VERSION,
  courseId,
  drills: {},
})

/**
 * Pure reducer. `recordResult` appends an attempt to its drill's list, but is
 * IDEMPOTENT per `attemptId` — a double-feed or StrictMode remount that records
 * the same terminal attempt twice writes once (first write wins). Never mutates.
 */
export function drillResultsReducer(state: DrillResults, action: DrillResultsAction): DrillResults {
  switch (action.type) {
    case 'recordResult': {
      const { result } = action
      const prev = state.drills[result.drillId] ?? []
      if (prev.some((r) => r.attemptId === result.attemptId)) return state
      const appended = [...prev, result]
      const capped = appended.length > RESULTS_PER_DRILL ? appended.slice(-RESULTS_PER_DRILL) : appended
      return { ...state, drills: { ...state.drills, [result.drillId]: capped } }
    }
    default:
      return state
  }
}

export function storageKey(courseId: string): string {
  return `first-tack:drills:${courseId}`
}

function resolveStorage(env?: DrillResultsEnv): StorageLike | null {
  if (env?.storage) return env.storage
  if (typeof window !== 'undefined' && window.localStorage) return window.localStorage
  return null
}

function isWellFormed(parsed: unknown, courseId: string): boolean {
  if (typeof parsed !== 'object' || parsed === null) return false
  const p = parsed as Record<string, unknown>
  return p.version === DRILLS_VERSION && p.courseId === courseId && typeof p.drills === 'object' && p.drills !== null
}

function backup(storage: StorageLike, courseId: string, raw: string, at: number): void {
  try {
    storage.setItem(`${storageKey(courseId)}:backup:${at}`, raw)
  } catch {
    // A failed backup write (quota) must not throw out of a load.
  }
}

/**
 * Load persisted results. Always returns a usable value and NEVER throws:
 * SSR / absent key → empty; corrupt JSON or a version/envelope mismatch → back up
 * the raw payload, then start fresh.
 */
export function loadDrillResults(courseId: string, env?: DrillResultsEnv): DrillResults {
  const storage = resolveStorage(env)
  if (!storage) return emptyDrillResults(courseId)
  const now = env?.now ?? Date.now
  const key = storageKey(courseId)

  let raw: string | null
  try {
    raw = storage.getItem(key)
  } catch {
    return emptyDrillResults(courseId)
  }
  if (raw === null) return emptyDrillResults(courseId)

  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch {
    backup(storage, courseId, raw, now())
    return emptyDrillResults(courseId)
  }

  if (!isWellFormed(parsed, courseId)) {
    backup(storage, courseId, raw, now())
    return emptyDrillResults(courseId)
  }
  return parsed as DrillResults
}

/** Persist results. SSR/quota-safe: signals via the return value, never throws. */
export function saveDrillResults(results: DrillResults, env?: DrillResultsEnv): { ok: boolean } {
  const storage = resolveStorage(env)
  if (!storage) return { ok: false }
  try {
    storage.setItem(storageKey(results.courseId), JSON.stringify(results))
    return { ok: true }
  } catch {
    return { ok: false }
  }
}
