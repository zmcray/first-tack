import { createPersistedStore } from '../app/persistedStore'
import type { PersistedStoreEnv } from '../app/persistedStore'
import { INCIDENT_RING, MAX_REVIEW_CARDS, REVIEW_VERSION } from './schema'
import type { Incident, ReviewCardCandidate } from './schema'

/**
 * Review-card candidate persistence — additive and ISOLATED from the lesson `Progress`
 * and drill-result stores (its own `first-tack:review:*` key + `REVIEW_VERSION`), so the
 * closed-loop producer (MCR-176) gains a queue with zero risk to the shipped contracts.
 * Two halves, both node-testable WITHOUT jsdom, mirroring `drills/results.ts`:
 *   - `reviewStoreReducer`: a PURE reducer. Dedups by `cardKey`; idempotent per incident
 *     `id` (a repeat id is a no-op, so a StrictMode remount / double-submit / reload-replay
 *     never double-counts); a NEW id increments `occurrences` and appends to the bounded
 *     `incidents` ring.
 *   - `loadReviewCards` / `saveReviewCards`: thin IO behind an INJECTABLE storage adapter
 *     + clock; SSR/quota/corruption-safe, never throws.
 */

export type { StorageLike } from '../app/persistedStore'

export type ReviewEnv = PersistedStoreEnv

export interface ReviewCards {
  readonly version: number
  readonly courseId: string
  readonly cards: Readonly<Record<string, ReviewCardCandidate>>
}

/** A mistake to record: the candidate's identity + the single incident that just happened. */
export interface ReviewInput {
  readonly cardKey: string
  readonly source: ReviewCardCandidate['source']
  readonly subSkill?: ReviewCardCandidate['subSkill']
  readonly misconceptionId?: string
  readonly incident: Incident
}

export type ReviewAction = { type: 'recordMistake'; input: ReviewInput }

export const emptyReviewCards = (courseId: string): ReviewCards => ({
  version: REVIEW_VERSION,
  courseId,
  cards: {},
})

const ring = (prev: readonly Incident[], next: Incident): readonly Incident[] => {
  const appended = [...prev, next]
  return appended.length > INCIDENT_RING ? appended.slice(-INCIDENT_RING) : appended
}

/**
 * Evict the LEAST-ENTRENCHED card when over the cap: fewest `occurrences`, tie-broken by
 * oldest `lastAt`. Never drops a high-frequency mistake the scheduler hasn't seen — the
 * opposite mistake of evicting by recency (which would protect the most-active cards).
 */
const evictIfNeeded = (cards: Record<string, ReviewCardCandidate>): Record<string, ReviewCardCandidate> => {
  const keys = Object.keys(cards)
  if (keys.length <= MAX_REVIEW_CARDS) return cards
  let victim = keys[0]
  for (const k of keys) {
    const c = cards[k]
    const v = cards[victim]
    if (c.occurrences < v.occurrences || (c.occurrences === v.occurrences && c.lastAt < v.lastAt)) {
      victim = k
    }
  }
  const { [victim]: _dropped, ...rest } = cards
  void _dropped
  return rest
}

/**
 * Pure reducer. `recordMistake` collapses by `cardKey`:
 *   - first time → a fresh candidate (`occurrences: 1`, `incidents: [incident]`).
 *   - a NEW incident `id` → `occurrences++`, advance `lastAt`, append to the ring, refresh
 *     `source`/`misconceptionId`/`subSkill`.
 *   - a REPEAT incident `id` (already in the ring) → no-op (idempotent). Never mutates.
 */
export function reviewStoreReducer(state: ReviewCards, action: ReviewAction): ReviewCards {
  switch (action.type) {
    case 'recordMistake': {
      const { input } = action
      const { incident } = input
      const prev = state.cards[input.cardKey]

      if (!prev) {
        const card: ReviewCardCandidate = {
          cardKey: input.cardKey,
          source: input.source,
          subSkill: input.subSkill,
          misconceptionId: input.misconceptionId,
          occurrences: 1,
          firstAt: incident.at,
          lastAt: incident.at,
          incidents: [incident],
        }
        const cards = evictIfNeeded({ ...state.cards, [input.cardKey]: card })
        return { ...state, cards }
      }

      // Idempotent: a repeat incident id (StrictMode remount, double submit, reload replay).
      if (prev.incidents.some((i) => i.id === incident.id)) return state

      const updated: ReviewCardCandidate = {
        ...prev,
        source: input.source,
        subSkill: input.subSkill ?? prev.subSkill,
        misconceptionId: input.misconceptionId ?? prev.misconceptionId,
        occurrences: prev.occurrences + 1,
        lastAt: Math.max(prev.lastAt, incident.at),
        incidents: ring(prev.incidents, incident),
      }
      return { ...state, cards: { ...state.cards, [input.cardKey]: updated } }
    }
    default:
      return state
  }
}

export function storageKey(courseId: string): string {
  return `first-tack:review:${courseId}`
}

function isWellFormed(parsed: unknown, courseId: string): boolean {
  if (typeof parsed !== 'object' || parsed === null) return false
  const p = parsed as Record<string, unknown>
  return p.courseId === courseId && typeof p.cards === 'object' && p.cards !== null
}

/**
 * Migration seam. No prior persisted versions yet, so any non-current version is
 * unmigratable: callers back up the raw payload and start fresh. A future version bump
 * adds a real `fromVersion → current` case here and returns the migrated value.
 */
export function migrate(raw: unknown, fromVersion: number): ReviewCards | null {
  void raw
  void fromVersion
  return null
}

/**
 * Load persisted candidates. Always returns a usable value and NEVER throws: SSR / absent
 * key → empty; corrupt JSON or a version/envelope mismatch → back up the raw payload, then
 * start fresh.
 */
export function loadReviewCards(courseId: string, env?: ReviewEnv): ReviewCards {
  return reviewStore(courseId, env).load()
}

// --- Deep validation (MCR-465): the envelope check trusts inner records, but a
// card missing `incidents` (or with junk counters) would throw inside the
// reducer / eviction — and `recordSimMistake` runs inside the sim's frame loop,
// so that throw permanently froze the sim. Drop individually malformed cards on
// load (never nuke the healthy rest of the store).

function isValidIncident(i: unknown): i is Incident {
  if (typeof i !== 'object' || i === null) return false
  const o = i as Record<string, unknown>
  return typeof o.id === 'string' && typeof o.at === 'number'
}

function isValidCard(c: unknown): c is ReviewCardCandidate {
  if (typeof c !== 'object' || c === null) return false
  const o = c as Record<string, unknown>
  return (
    typeof o.cardKey === 'string' &&
    typeof o.source === 'object' &&
    o.source !== null &&
    typeof o.occurrences === 'number' &&
    typeof o.firstAt === 'number' &&
    typeof o.lastAt === 'number' &&
    Array.isArray(o.incidents) &&
    o.incidents.every(isValidIncident)
  )
}

/** Keep only cards the reducer / eviction can safely dereference. */
function sanitizeReviewCards(v: ReviewCards): ReviewCards {
  const cards: Record<string, ReviewCardCandidate> = {}
  for (const [cardKey, card] of Object.entries(v.cards as Record<string, unknown>)) {
    if (isValidCard(card)) cards[cardKey] = card
  }
  return { ...v, cards }
}

/** The shared machinery bound to this store's key/version/envelope (MCR-467). */
function reviewStore(courseId: string, env?: ReviewEnv) {
  return createPersistedStore<ReviewCards>(
    {
      key: storageKey(courseId),
      version: REVIEW_VERSION,
      empty: () => emptyReviewCards(courseId),
      isWellFormed: (parsed) => isWellFormed(parsed, courseId),
      sanitize: sanitizeReviewCards,
      migrate,
    },
    env,
  )
}

/** Persist candidates. SSR/quota-safe: signals via the return value, never throws. */
export function saveReviewCards(cards: ReviewCards, env?: ReviewEnv): { ok: boolean } {
  return reviewStore(cards.courseId, env).save(cards)
}
