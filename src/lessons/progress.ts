import { PROGRESS_VERSION } from './schema'
import type {
  CheckpointAttempt,
  CheckpointId,
  CheckpointProgress,
  CourseId,
  LessonId,
  LessonProgress,
  LessonStatus,
  Progress,
} from './schema'

export type { CheckpointAttempt } from './schema'

/**
 * Progress model + persistence — the localStorage contract MCR-178 (mastery) and
 * MCR-176/177 (review cards) read with no later migration. See KTD-5 of
 * docs/plans/plan-2026-06-14-lessons-engine.md.
 *
 * Two halves, both node-testable WITHOUT jsdom:
 *   - `progressReducer`: a PURE reducer (never mutates its input; tests freeze it).
 *   - `loadProgress` / `saveProgress`: thin IO behind an INJECTABLE storage
 *     adapter + clock, SSR/quota/corruption-safe (guard window, try/catch,
 *     never throw, back up before discarding).
 *
 * No module-top-level localStorage access — every window touch is lazy, inside a
 * function, so importing this module is SSR-safe.
 */

// ---------------------------------------------------------------------------
// Injectable IO seam
// ---------------------------------------------------------------------------

/** The slice of the Web Storage API this module uses. A Map-backed fake in tests. */
export interface StorageLike {
  getItem(key: string): string | null
  setItem(key: string, value: string): void
  removeItem(key: string): void
}

/**
 * Injected environment. Defaults: `window.localStorage` (guarded by a
 * `typeof window` check) and `Date.now`. Tests pass a fake storage + fixed clock.
 */
export interface ProgressEnv {
  storage?: StorageLike
  now?: () => number
}

/**
 * Resolve the storage adapter. Prefers an injected one; otherwise lazily reaches
 * for `window.localStorage` only when a real `window` exists (SSR-safe). Returns
 * `null` when neither is available — callers degrade, never throw.
 */
function resolveStorage(env?: ProgressEnv): StorageLike | null {
  if (env?.storage) return env.storage
  if (typeof window !== 'undefined' && window.localStorage) return window.localStorage
  return null
}

function resolveNow(env?: ProgressEnv): () => number {
  return env?.now ?? Date.now
}

// ---------------------------------------------------------------------------
// Reducer
// ---------------------------------------------------------------------------

/**
 * The checkpoint ids each lesson owns — the minimal course shape `completeLesson`
 * needs to derive completion. Deliberately DECOUPLED from the content `Course`
 * (schema.ts) so the reducer never depends on the full lesson/block shape; the
 * player maps the content course to this view. Named distinctly so there is no
 * second `Course` type in this package.
 */
export interface LessonCheckpointIds {
  readonly id: LessonId
  readonly checkpointIds: readonly CheckpointId[]
}

export interface CompletionCourse {
  readonly id: CourseId
  readonly version: number
  readonly lessons: readonly LessonCheckpointIds[]
}

export type ProgressAction =
  | { type: 'visitLesson'; lessonId: LessonId; at: number }
  | { type: 'recordAttempt'; lessonId: LessonId; checkpointId: CheckpointId; attempt: CheckpointAttempt }
  | { type: 'completeLesson'; lessonId: LessonId; course: CompletionCourse }

const EMPTY_LESSON_PROGRESS = (at: number): LessonProgress => ({
  status: 'in-progress',
  lastVisitedAt: at,
  checkpoints: {},
})

/** Read a lesson's record, defaulting to a fresh in-progress one keyed at `at`. */
function lessonOf(state: Progress, lessonId: LessonId, at: number): LessonProgress {
  return state.lessons[lessonId] ?? EMPTY_LESSON_PROGRESS(at)
}

/** Immutably write one lesson record back into a new Progress. */
function withLesson(state: Progress, lessonId: LessonId, lesson: LessonProgress): Progress {
  return {
    ...state,
    lessons: { ...state.lessons, [lessonId]: lesson },
  }
}

/**
 * Pure progress reducer. NEVER mutates its input — returns fresh objects/arrays
 * at every level it touches. Unknown actions return the same reference.
 */
export function progressReducer(state: Progress, action: ProgressAction): Progress {
  switch (action.type) {
    case 'visitLesson': {
      const existing = state.lessons[action.lessonId]
      if (!existing) {
        return withLesson(state, action.lessonId, EMPTY_LESSON_PROGRESS(action.at))
      }
      // Never downgrade a 'complete' (or 'in-progress') status; just bump the visit time.
      const status = existing.status === 'not-started' ? 'in-progress' : existing.status
      return withLesson(state, action.lessonId, {
        ...existing,
        status,
        lastVisitedAt: action.at,
      })
    }

    case 'recordAttempt': {
      const lesson = lessonOf(state, action.lessonId, action.attempt.at)
      const prev: CheckpointProgress = lesson.checkpoints[action.checkpointId] ?? { attempts: [] }
      const checkpoint: CheckpointProgress = {
        attempts: [...prev.attempts, action.attempt],
      }
      return withLesson(state, action.lessonId, {
        ...lesson,
        checkpoints: { ...lesson.checkpoints, [action.checkpointId]: checkpoint },
      })
    }

    case 'completeLesson': {
      const lesson = state.lessons[action.lessonId]
      if (!lesson) return state
      // Freeze the first completion. completeLesson fires on every checkpoint
      // submit; once complete, recomputing completedAt would drift it forward and
      // churn state. MCR-178 reads a stable completion timestamp.
      if (lesson.status === 'complete') return state
      const meta = action.course.lessons.find((l) => l.id === action.lessonId)
      const checkpointIds = meta?.checkpointIds ?? []

      // Completion is DERIVED: every checkpoint must have at least one correct attempt.
      let completedAt: number | undefined
      const complete = checkpointIds.every((cid) => {
        const cp = lesson.checkpoints[cid]
        if (!cp) return false
        const won = cp.attempts.filter((a) => a.correct)
        if (won.length === 0) return false
        // The completion timestamp is the latest first-correct moment across checkpoints.
        const firstWin = won[0].at
        if (completedAt === undefined || firstWin > completedAt) completedAt = firstWin
        return true
      })

      if (!complete) return state
      return withLesson(state, action.lessonId, {
        ...lesson,
        status: 'complete',
        completedAt,
      })
    }

    default:
      return state
  }
}

// ---------------------------------------------------------------------------
// Persistence
// ---------------------------------------------------------------------------

export function storageKey(courseId: CourseId): string {
  return `first-tack:progress:${courseId}`
}

export function emptyProgress(courseId: CourseId, courseVersion: number): Progress {
  return {
    version: PROGRESS_VERSION,
    courseId,
    courseVersion,
    lessons: {},
  }
}

/**
 * Migration seam. There are no prior persisted versions yet, so any non-current
 * version is unmigratable: callers back up the raw payload and fall back to
 * empty. A future version bump adds a real `fromVersion → current` case here and
 * returns the migrated Progress instead of `null`.
 */
export function migrate(raw: unknown, fromVersion: number): Progress | null {
  // No historical versions to upgrade from yet. A future version bump branches
  // on `fromVersion` and transforms `raw`; until then every non-current version
  // is unmigratable → the caller backs up the raw payload and starts fresh
  // (never a silent discard).
  void raw
  void fromVersion
  return null
}

/**
 * Structural guard for a same-schema-version payload. Trusted only when the
 * envelope matches (courseId + courseVersion) and `lessons` is a plain object.
 * This makes a COURSE_VERSION bump actually reset progress (the documented lever)
 * and stops a corrupt-but-versioned object (e.g. `{version:1}` with no lessons)
 * from reaching — and crashing — the reducer / player.
 */
function isWellFormedProgress(parsed: unknown, courseId: CourseId, courseVersion: number): boolean {
  if (typeof parsed !== 'object' || parsed === null) return false
  const p = parsed as Record<string, unknown>
  return (
    p.courseId === courseId &&
    p.courseVersion === courseVersion &&
    typeof p.lessons === 'object' &&
    p.lessons !== null
  )
}

/** Persist the raw payload under a timestamped backup key before discarding it. */
function backup(storage: StorageLike, courseId: CourseId, raw: string, at: number): void {
  try {
    storage.setItem(`${storageKey(courseId)}:backup:${at}`, raw)
  } catch {
    // A failed backup write (e.g. quota) must not throw out of a load.
  }
}

/**
 * Load persisted progress. Always returns a usable Progress and NEVER throws:
 *   - SSR / no storage → emptyProgress.
 *   - absent key → emptyProgress.
 *   - corrupt JSON → back up the raw payload, return emptyProgress.
 *   - version mismatch → run `migrate`; on failure back up + return emptyProgress.
 */
export function loadProgress(courseId: CourseId, courseVersion: number, env?: ProgressEnv): Progress {
  const storage = resolveStorage(env)
  if (!storage) return emptyProgress(courseId, courseVersion)

  const now = resolveNow(env)
  const key = storageKey(courseId)

  let raw: string | null
  try {
    raw = storage.getItem(key)
  } catch {
    return emptyProgress(courseId, courseVersion)
  }
  if (raw === null) return emptyProgress(courseId, courseVersion)

  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch {
    // Corrupt payload — preserve it, then start fresh.
    backup(storage, courseId, raw, now())
    return emptyProgress(courseId, courseVersion)
  }

  const version =
    typeof parsed === 'object' && parsed !== null && 'version' in parsed
      ? (parsed as { version: unknown }).version
      : undefined

  if (version !== PROGRESS_VERSION) {
    // Unknown / stale schema version: try migration, else back up + start fresh.
    const migrated = migrate(parsed, typeof version === 'number' ? version : -1)
    if (migrated) return migrated
    backup(storage, courseId, raw, now())
    return emptyProgress(courseId, courseVersion)
  }

  // Same schema version, but still untrusted: a structurally corrupt envelope or a
  // stale courseVersion (content rewritten + COURSE_VERSION bumped) must not reach
  // the reducer. Back up + reset on any mismatch — the same safety net as a bump.
  if (!isWellFormedProgress(parsed, courseId, courseVersion)) {
    backup(storage, courseId, raw, now())
    return emptyProgress(courseId, courseVersion)
  }

  return parsed as Progress
}

const statusRank: Record<LessonStatus, number> = {
  'not-started': 0,
  'in-progress': 1,
  complete: 2,
}

function strongestStatus(a: LessonStatus, b: LessonStatus): LessonStatus {
  return statusRank[a] >= statusRank[b] ? a : b
}

function mergeCompletedAt(a?: number, b?: number): number | undefined {
  if (a === undefined) return b
  if (b === undefined) return a
  return Math.min(a, b)
}

function mergeAttempts(
  persisted: readonly CheckpointAttempt[],
  incoming: readonly CheckpointAttempt[],
): readonly CheckpointAttempt[] {
  const byAt = new Map<number, CheckpointAttempt>()
  for (const attempt of persisted) byAt.set(attempt.at, attempt)
  for (const attempt of incoming) {
    if (!byAt.has(attempt.at)) byAt.set(attempt.at, attempt)
  }
  return [...byAt.values()].sort((a, b) => a.at - b.at)
}

function mergeCheckpointProgress(
  persisted: CheckpointProgress | undefined,
  incoming: CheckpointProgress | undefined,
): CheckpointProgress {
  return {
    attempts: mergeAttempts(persisted?.attempts ?? [], incoming?.attempts ?? []),
  }
}

function mergeLessonProgress(persisted: LessonProgress | undefined, incoming: LessonProgress): LessonProgress {
  if (!persisted) return incoming

  const checkpointIds = new Set([...Object.keys(persisted.checkpoints), ...Object.keys(incoming.checkpoints)])
  const checkpoints: Record<CheckpointId, CheckpointProgress> = {}
  for (const checkpointId of checkpointIds) {
    checkpoints[checkpointId] = mergeCheckpointProgress(
      persisted.checkpoints[checkpointId],
      incoming.checkpoints[checkpointId],
    )
  }

  const completedAt = mergeCompletedAt(persisted.completedAt, incoming.completedAt)
  return {
    status: strongestStatus(persisted.status, incoming.status),
    ...(completedAt === undefined ? {} : { completedAt }),
    lastVisitedAt: Math.max(persisted.lastVisitedAt, incoming.lastVisitedAt),
    checkpoints,
  }
}

export function mergeProgressForSave(persisted: Progress, incoming: Progress): Progress {
  const lessonIds = new Set([...Object.keys(persisted.lessons), ...Object.keys(incoming.lessons)])
  const lessons: Record<LessonId, LessonProgress> = {}
  for (const lessonId of lessonIds) {
    const incomingLesson = incoming.lessons[lessonId]
    lessons[lessonId] = incomingLesson
      ? mergeLessonProgress(persisted.lessons[lessonId], incomingLesson)
      : persisted.lessons[lessonId]
  }
  return { ...incoming, lessons }
}

/**
 * Persist progress. SSR/quota-safe: guards storage, swallows a throwing
 * `setItem` (quota), and signals via the return value rather than throwing.
 */
export function saveProgress(progress: Progress, env?: ProgressEnv): { ok: boolean } {
  const storage = resolveStorage(env)
  if (!storage) return { ok: false }
  const merged = mergeProgressForSave(loadProgress(progress.courseId, progress.courseVersion, env), progress)
  try {
    storage.setItem(storageKey(progress.courseId), JSON.stringify(merged))
    return { ok: true }
  } catch {
    return { ok: false }
  }
}
