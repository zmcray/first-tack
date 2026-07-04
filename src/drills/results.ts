import { createPersistedStore } from '../app/persistedStore'
import type { PersistedStoreEnv } from '../app/persistedStore'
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

export type { StorageLike } from '../app/persistedStore'

export type DrillResultsEnv = PersistedStoreEnv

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

function isWellFormed(parsed: unknown, courseId: string): boolean {
  if (typeof parsed !== 'object' || parsed === null) return false
  const p = parsed as Record<string, unknown>
  return p.courseId === courseId && typeof p.drills === 'object' && p.drills !== null
}

// --- Deep validation (MCR-465): the envelope check trusts inner records, but a
// non-array drill entry (or a junk element inside one) would throw inside the
// reducer's `prev.some(...)`. Drop individually malformed records on load
// (never nuke the healthy rest of the store).

function isValidResult(r: unknown): r is DrillResult {
  if (typeof r !== 'object' || r === null) return false
  const o = r as Record<string, unknown>
  return (
    typeof o.attemptId === 'string' &&
    typeof o.drillId === 'string' &&
    typeof o.passed === 'boolean' &&
    typeof o.at === 'number'
  )
}

/** Keep only drill lists (and entries) the reducer can safely dereference. */
function sanitizeDrillResults(d: DrillResults): DrillResults {
  const drills: Record<DrillId, readonly DrillResult[]> = {}
  for (const [drillId, list] of Object.entries(d.drills as Record<string, unknown>)) {
    if (!Array.isArray(list)) continue
    drills[drillId] = list.filter(isValidResult)
  }
  return { ...d, drills }
}

/** The shared machinery bound to this store's key/version/envelope (MCR-467). */
function drillResultsStore(courseId: string, env?: DrillResultsEnv) {
  return createPersistedStore<DrillResults>(
    {
      key: storageKey(courseId),
      version: DRILLS_VERSION,
      empty: () => emptyDrillResults(courseId),
      isWellFormed: (parsed) => isWellFormed(parsed, courseId),
      sanitize: sanitizeDrillResults,
    },
    env,
  )
}

/**
 * Load persisted results. Always returns a usable value and NEVER throws:
 * SSR / absent key → empty; corrupt JSON or a version/envelope mismatch → back up
 * the raw payload, then start fresh.
 */
export function loadDrillResults(courseId: string, env?: DrillResultsEnv): DrillResults {
  return drillResultsStore(courseId, env).load()
}

/** Persist results. SSR/quota-safe: signals via the return value, never throws. */
export function saveDrillResults(results: DrillResults, env?: DrillResultsEnv): { ok: boolean } {
  return drillResultsStore(results.courseId, env).save(results)
}
