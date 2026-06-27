import type { ReviewCardCandidate } from './schema'

export interface StorageLike {
  getItem(key: string): string | null
  setItem(key: string, value: string): void
  removeItem(key: string): void
}

export interface SrsEnv {
  storage?: StorageLike
  now?: () => number
}

export type ReviewRating = 'again' | 'hard' | 'good' | 'easy'
export type ReviewGenre = 'atomic' | 'scenario'
export type ReviewQueueStatus = 'due' | 'new'

export interface SrsCardState {
  readonly cardKey: string
  /** epoch ms */
  readonly dueAt: number
  /** epoch ms */
  readonly lastReviewedAt: number
  readonly reviewCount: number
  readonly lapseCount: number
  /**
   * FSRS-style difficulty on a bounded 1..10 scale. Higher means harder.
   * Kept deliberately simple for MCR-177; MCR-178 can read it but does not own it.
   */
  readonly difficulty: number
  /** FSRS-style memory stability in days. */
  readonly stability: number
  /** Days elapsed between the previous review and this one, clamped at 0. */
  readonly elapsedDays: number
  readonly lastRating: ReviewRating
  /** Compact review history summary; avoids storing an unbounded event log. */
  readonly ratingCounts: Readonly<Record<ReviewRating, number>>
}

export interface SrsSchedule {
  readonly version: number
  readonly courseId: string
  readonly cards: Readonly<Record<string, SrsCardState>>
}

export interface ReviewQueueItem {
  readonly cardKey: string
  readonly status: ReviewQueueStatus
  readonly genre: ReviewGenre
  readonly candidate: ReviewCardCandidate
  readonly schedule?: SrsCardState
}

export type SrsAction = {
  type: 'reviewCard'
  cardKey: string
  rating: ReviewRating
  /** epoch ms */
  at: number
}

export const SRS_VERSION = 1
export const DESIRED_RETENTION = 0.9
export const MAX_DAILY_REVIEWS = 20
export const MAX_NEW_PER_DAY = 20

const DAY_MS = 24 * 60 * 60 * 1000
const AGAIN_INTERVAL_MS = 10 * 60 * 1000

export const emptySrsSchedule = (courseId: string): SrsSchedule => ({
  version: SRS_VERSION,
  courseId,
  cards: {},
})

const clamp = (value: number, min: number, max: number): number => Math.min(max, Math.max(min, value))

const elapsedDays = (prev: SrsCardState | undefined, at: number): number =>
  prev ? Math.max(0, (at - prev.lastReviewedAt) / DAY_MS) : 0

const nextDifficulty = (prev: SrsCardState | undefined, rating: ReviewRating): number => {
  const start = prev?.difficulty ?? 5
  const delta = rating === 'again' ? 0.8 : rating === 'hard' ? 0.35 : rating === 'good' ? -0.05 : -0.35
  return clamp(Number((start + delta).toFixed(2)), 1, 10)
}

const nextStability = (prev: SrsCardState | undefined, rating: ReviewRating): number => {
  const start = prev?.stability ?? 1
  const next =
    rating === 'again'
      ? Math.max(0.1, start * 0.45)
      : rating === 'hard'
        ? start * 1.2
        : rating === 'good'
          ? start * 2.5
          : start * 4
  return Number(next.toFixed(3))
}

const nextRatingCounts = (
  prev: SrsCardState | undefined,
  rating: ReviewRating,
): Readonly<Record<ReviewRating, number>> => {
  const start = prev?.ratingCounts ?? { again: 0, hard: 0, good: 0, easy: 0 }
  return { ...start, [rating]: start[rating] + 1 }
}

const intervalMs = (rating: ReviewRating, stability: number, reviewCount: number): number => {
  if (rating === 'again') return AGAIN_INTERVAL_MS

  const firstReviewDays = rating === 'hard' ? 1 : rating === 'good' ? 3 : 5
  if (reviewCount === 1) return firstReviewDays * DAY_MS

  const retentionFactor = Math.log(DESIRED_RETENTION) / Math.log(0.9)
  const multiplier = rating === 'hard' ? 0.75 : rating === 'good' ? 1 : 1.4
  const days = Math.max(rating === 'hard' ? 1 : 2, stability * retentionFactor * multiplier)
  return days * DAY_MS
}

export function srsReducer(state: SrsSchedule, action: SrsAction): SrsSchedule {
  switch (action.type) {
    case 'reviewCard': {
      const prev = state.cards[action.cardKey]
      const reviewCount = (prev?.reviewCount ?? 0) + 1
      const stability = nextStability(prev, action.rating)
      const dueAt = Math.round(action.at + intervalMs(action.rating, stability, reviewCount))
      const card: SrsCardState = {
        cardKey: action.cardKey,
        dueAt,
        lastReviewedAt: action.at,
        reviewCount,
        lapseCount: (prev?.lapseCount ?? 0) + (action.rating === 'again' ? 1 : 0),
        difficulty: nextDifficulty(prev, action.rating),
        stability,
        elapsedDays: elapsedDays(prev, action.at),
        lastRating: action.rating,
        ratingCounts: nextRatingCounts(prev, action.rating),
      }
      return { ...state, cards: { ...state.cards, [action.cardKey]: card } }
    }
    default:
      return state
  }
}

export function genreForCandidate(candidate: ReviewCardCandidate): ReviewGenre {
  return candidate.source.kind === 'checkpoint' ? 'atomic' : 'scenario'
}

interface ReviewCardsLike {
  readonly cards: Readonly<Record<string, ReviewCardCandidate>>
}

export interface BuildReviewQueueOptions {
  /** epoch ms */
  now: number
  maxDailyReviews?: number
  maxNewCards?: number
}

const dueSort = (a: ReviewQueueItem, b: ReviewQueueItem): number => {
  const aDue = a.schedule?.dueAt ?? 0
  const bDue = b.schedule?.dueAt ?? 0
  if (aDue !== bDue) return aDue - bDue
  if (a.candidate.occurrences !== b.candidate.occurrences) return b.candidate.occurrences - a.candidate.occurrences
  if (a.candidate.lastAt !== b.candidate.lastAt) return b.candidate.lastAt - a.candidate.lastAt
  return a.cardKey.localeCompare(b.cardKey)
}

const newSort = (a: ReviewQueueItem, b: ReviewQueueItem): number => {
  if (a.candidate.occurrences !== b.candidate.occurrences) return b.candidate.occurrences - a.candidate.occurrences
  if (a.candidate.lastAt !== b.candidate.lastAt) return b.candidate.lastAt - a.candidate.lastAt
  return a.cardKey.localeCompare(b.cardKey)
}

export function buildReviewQueue(
  candidates: ReviewCardsLike,
  schedule: SrsSchedule,
  options: BuildReviewQueueOptions,
): readonly ReviewQueueItem[] {
  const maxDailyReviews = options.maxDailyReviews ?? MAX_DAILY_REVIEWS
  const maxNewCards = options.maxNewCards ?? MAX_NEW_PER_DAY
  const due: ReviewQueueItem[] = []
  const fresh: ReviewQueueItem[] = []

  for (const candidate of Object.values(candidates.cards)) {
    const scheduled = schedule.cards[candidate.cardKey]
    if (scheduled) {
      if (scheduled.dueAt <= options.now) {
        due.push({
          cardKey: candidate.cardKey,
          status: 'due',
          genre: genreForCandidate(candidate),
          candidate,
          schedule: scheduled,
        })
      }
      continue
    }

    fresh.push({
      cardKey: candidate.cardKey,
      status: 'new',
      genre: genreForCandidate(candidate),
      candidate,
    })
  }

  const dueItems = due.sort(dueSort).slice(0, maxDailyReviews)
  const remaining = Math.max(0, maxDailyReviews - dueItems.length)
  const newItems = fresh.sort(newSort).slice(0, Math.min(maxNewCards, remaining))
  return [...dueItems, ...newItems]
}

export function srsStorageKey(courseId: string): string {
  return `first-tack:srs:${courseId}`
}

function resolveStorage(env?: SrsEnv): StorageLike | null {
  if (env?.storage) return env.storage
  if (typeof window !== 'undefined' && window.localStorage) return window.localStorage
  return null
}

function isWellFormed(parsed: unknown, courseId: string): boolean {
  if (typeof parsed !== 'object' || parsed === null) return false
  const p = parsed as Record<string, unknown>
  return p.version === SRS_VERSION && p.courseId === courseId && typeof p.cards === 'object' && p.cards !== null
}

function backup(storage: StorageLike, courseId: string, raw: string, at: number): void {
  try {
    storage.setItem(`${srsStorageKey(courseId)}:backup:${at}`, raw)
  } catch {
    // A failed backup write must not throw out of a load.
  }
}

export function migrateSrsSchedule(raw: unknown, fromVersion: number): SrsSchedule | null {
  void raw
  void fromVersion
  return null
}

export function loadSrsSchedule(courseId: string, env?: SrsEnv): SrsSchedule {
  const storage = resolveStorage(env)
  if (!storage) return emptySrsSchedule(courseId)
  const now = env?.now ?? Date.now
  const key = srsStorageKey(courseId)

  let raw: string | null
  try {
    raw = storage.getItem(key)
  } catch {
    return emptySrsSchedule(courseId)
  }
  if (raw === null) return emptySrsSchedule(courseId)

  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch {
    backup(storage, courseId, raw, now())
    return emptySrsSchedule(courseId)
  }

  const version =
    typeof parsed === 'object' && parsed !== null && 'version' in parsed
      ? (parsed as { version: unknown }).version
      : undefined

  if (version !== SRS_VERSION) {
    const migrated = migrateSrsSchedule(parsed, typeof version === 'number' ? version : -1)
    if (migrated) return migrated
    backup(storage, courseId, raw, now())
    return emptySrsSchedule(courseId)
  }

  if (!isWellFormed(parsed, courseId)) {
    backup(storage, courseId, raw, now())
    return emptySrsSchedule(courseId)
  }

  return parsed as SrsSchedule
}

export function saveSrsSchedule(schedule: SrsSchedule, env?: SrsEnv): { ok: boolean } {
  const storage = resolveStorage(env)
  if (!storage) return { ok: false }
  try {
    storage.setItem(srsStorageKey(schedule.courseId), JSON.stringify(schedule))
    return { ok: true }
  } catch {
    return { ok: false }
  }
}
