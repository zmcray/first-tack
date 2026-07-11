import type { GapCode } from '../drills/schema'
import type { CheckpointId, DrillId, LessonId, OptionId, SubSkillId } from '../lessons/schema'

/**
 * Review-card candidate schema — the closed-loop PRODUCER contract (MCR-176).
 * Sim mistakes, drill gaps, and checkpoint failures become deduplicated review-card
 * CANDIDATES; the scheduler (MCR-177) and mastery model (MCR-178) bind to this shape.
 *
 * ID-STABILITY CONTRACT: `cardKey` and every `CardSource` id below is a STABLE key —
 * MCR-177/178 persist against them. Treat them like the sim's telemetry event names:
 * never rename a shipped key.
 *
 * Constraints mirror the lessons/drills schemas: `erasableSyntaxOnly` (literal unions,
 * no enums) and `verbatimModuleSyntax` (type-only imports). This module is DATA + types;
 * behavior lives in store.ts / mapping.ts / classifier.ts / coach.ts.
 *
 * source → genre (for MCR-177, NOT persisted — derivable, so no migration obligation):
 *   checkpoint → atomic (knowledge recall);  drill / sim → scenario (skill-in-context).
 */

/** A sustained sim mistake the per-step classifier detects. Stable keys (cardKey suffix). */
export type MistakeKind = 'pinching' | 'sustained-luff' | 'in-irons'

/**
 * What produced a candidate. Explicit discriminated union so `gap` / `optionId` /
 * `mistakeKind` stay FIRST-CLASS (never lost in an opaque blob). MCR-177 derives the
 * card genre + content from this; MCR-178 reads `subSkill` / `misconceptionId`.
 */
export type CardSource =
  | {
      readonly kind: 'checkpoint'
      readonly lessonId: LessonId
      readonly checkpointId: CheckpointId
      /** The wrong option submitted (when the question kind has options). */
      readonly optionId?: OptionId
      /** The misconception the wrong answer matched, when one did (tutor vocabulary). */
      readonly misconceptionId?: string
    }
  | {
      readonly kind: 'drill'
      readonly drillId: DrillId
      readonly subSkill: SubSkillId
      readonly gap: GapCode
    }
  | {
      readonly kind: 'sim'
      readonly mistakeKind: MistakeKind
      /** Optional skill tag for mastery; left unset in v1 unless a clean mapping exists. */
      readonly subSkill?: SubSkillId
    }

/** One recorded occurrence of a mistake. `id` dedups (across reloads); `at` carries FSRS spacing. */
export interface Incident {
  /** Stable per-incident id: drill `attemptId`, `${checkpointId}:${at}`, or `${mistakeKind}@${episodeStartT}`. */
  readonly id: string
  /** epoch ms */
  readonly at: number
}

/**
 * A deduplicated review-card candidate. Repeated mistakes of the same concept collapse
 * into ONE candidate (keyed by `cardKey`) — the producer-side guard behind the PRD's
 * ≤20-cards/day cap — while `incidents` retains the recent {id, at} ring so the scheduler
 * keeps both the dedup key and the inter-mistake spacing.
 */
export interface ReviewCardCandidate {
  readonly cardKey: string
  readonly source: CardSource
  /** Skill the card trains (links to mastery). Mirrors `source.subSkill` when present. */
  readonly subSkill?: SubSkillId
  /** Tutor-vocabulary tag, when the source carried one. */
  readonly misconceptionId?: string
  /** Monotonic total occurrences (may exceed `incidents.length` once the ring caps). */
  readonly occurrences: number
  /** epoch ms of the first recorded incident. */
  readonly firstAt: number
  /** epoch ms of the most recent recorded incident. */
  readonly lastAt: number
  /** Bounded ring of recent incidents, oldest first (capped at INCIDENT_RING). */
  readonly incidents: readonly Incident[]
}

/** Current persisted-store schema version. Bump → add a migration in store.ts. */
export const REVIEW_VERSION = 1

/** Recent incidents kept per candidate — bounds localStorage while preserving FSRS spacing. */
export const INCIDENT_RING = 30

/** Most candidates kept before evicting the least-entrenched — bounds the store. */
export const MAX_REVIEW_CARDS = 200

// --- cardKey helpers (the stable identity keys MCR-177/178 bind to) ---

export const checkpointCardKey = (lessonId: LessonId, checkpointId: CheckpointId): string =>
  `checkpoint:${lessonId}:${checkpointId}`

export const drillCardKey = (subSkill: SubSkillId): string => `drill:${subSkill}`

export const simCardKey = (mistakeKind: MistakeKind): string => `sim:${mistakeKind}`
