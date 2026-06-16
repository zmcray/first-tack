import type { DrillResult } from '../drills/schema'
import type { CheckpointId, LessonId, OptionId } from '../lessons/schema'
import { checkpointCardKey, drillCardKey } from './schema'
import type { ReviewInput } from './store'

/**
 * Pure signal mapping — turns the two ALREADY-classified mistake signals into review
 * `ReviewInput`s the store dedups. The third source (sim telemetry) is classified in
 * classifier.ts and mapped in feed.ts (it alone needs the injected wall-clock; drills and
 * checkpoints already carry an epoch `at`, which doubles as the stable incident identity).
 */

/** Fields the caller (U6 wiring) assembles for a checkpoint miss. */
export interface CheckpointMiss {
  readonly lessonId: LessonId
  readonly checkpointId: CheckpointId
  /** The wrong option submitted (when the question kind has options). */
  readonly optionId?: OptionId
  /** The misconception the wrong answer matched (derived via matchMisconception), when any. */
  readonly misconceptionId?: string
  /** The CheckpointAttempt's epoch `at` — the stable identity of THIS attempt. */
  readonly at: number
}

/**
 * A failed checkpoint attempt → a review input keyed by its checkpoint. The incident `id`
 * is `${checkpointId}:${at}`, so re-feeding the same attempt (the same `at`) dedups while a
 * later wrong attempt increments.
 */
export function candidateFromCheckpointMiss(miss: CheckpointMiss): ReviewInput {
  return {
    cardKey: checkpointCardKey(miss.lessonId, miss.checkpointId),
    source: {
      kind: 'checkpoint',
      lessonId: miss.lessonId,
      checkpointId: miss.checkpointId,
      optionId: miss.optionId,
      misconceptionId: miss.misconceptionId,
    },
    misconceptionId: miss.misconceptionId,
    incident: { id: `${miss.checkpointId}:${miss.at}`, at: miss.at },
  }
}

/**
 * A FAILED drill attempt (a `DrillResult` with a `gap`) → a review input keyed by its
 * sub-skill. A passed drill (or a fail with no gap) maps to `null` — no card. The incident
 * `id` is the drill `attemptId`, so a double-feed of the same attempt dedups.
 */
export function candidateFromDrillResult(result: DrillResult): ReviewInput | null {
  if (result.passed || !result.gap) return null
  return {
    cardKey: drillCardKey(result.subSkill),
    source: { kind: 'drill', drillId: result.drillId, subSkill: result.subSkill, gap: result.gap },
    subSkill: result.subSkill,
    incident: { id: result.attemptId, at: result.at },
  }
}
