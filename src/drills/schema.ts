import type { BoatState, Environment, PointOfSail, Vec2 } from '../sim'
import type { SubSkillId } from '../lessons/schema'

/**
 * Drill contract — the forward-compatibility surface MCR-176 (telemetry feed) and
 * MCR-178 (mastery) bind to. Drills are authored as DATA; the pure evaluator
 * (`evaluator.ts`) interprets any drill, and pass/fail is DERIVED from the sim
 * (boat state per fixed step + telemetry events), never a scripted waypoint table.
 *
 * Constraints mirror the lessons schema: `erasableSyntaxOnly` (literal unions, no
 * enums), `verbatimModuleSyntax` (type-only imports), and the ID-stability
 * contract — every id below (drill, marker) is a STABLE key results persist
 * against; never rename a shipped id.
 *
 * Coordinates are SIM-WORLD `Vec2` (x = east, y = north — the frame the boat's
 * `pos` lives in). The runner adapts them to Three.js via `frameAdapter`; the
 * evaluator never touches render coordinates.
 */

export type DrillId = string

/**
 * An oriented gate: the two sim-world endpoints plus the rough direction a valid
 * crossing travels (the course heading through the gate). A crossing counts only
 * when the boat's per-step path crosses the a–b segment AND its displacement has a
 * positive component along `through` — so crossing the wrong way never passes.
 */
export interface Gate {
  readonly a: Vec2
  readonly b: Vec2
  readonly through: Vec2
}

/** What a drill grades. Exactly one criterion per drill (PRD: one sub-skill per drill). */
export type DrillCriteria =
  | {
      readonly kind: 'hold-band'
      readonly band: PointOfSail
      /** Continuous sim-seconds in `band` required to pass. */
      readonly seconds: number
      /** Bands that immediately fail the attempt (e.g. drifting into the no-go zone). */
      readonly failOn: readonly PointOfSail[]
    }
  | {
      readonly kind: 'cross-gate'
      readonly gate: Gate
      readonly afterManeuver: 'tack' | 'jibe'
      /** Steps the maneuver must stay controlled (speed up, no luff/no-go) to count. */
      readonly controlledSteps: number
      /** Minimum boat speed (m/s) for the maneuver to count as controlled. */
      readonly minSpeed: number
    }

/** The specific way an attempt fell short — drives the task-gap-action debrief copy. */
export type GapCode =
  | 'timed-out'
  | 'drifted-to-no-go'
  | 'crossed-without-maneuvering'
  | 'maneuvered-but-missed-gate'
  | 'wrong-gate-direction'
  | 'tried-to-tack-not-jibe'
  | 'tried-to-jibe-not-tack'
  | 'stalled-in-the-turn'

export interface DrillScenario {
  /** Boat state overrides at the start of the attempt (heading, position, speed). */
  readonly initial?: Partial<BoatState>
  /** Wind overrides; defaults to the sim's steady breeze. */
  readonly env?: Partial<Environment>
}

export interface Drill {
  readonly id: DrillId
  readonly subSkill: SubSkillId
  readonly title: string
  /** The visible "task": what the learner is asked to do (the debrief's first line). */
  readonly objective: string
  readonly scenario: DrillScenario
  readonly criteria: DrillCriteria
  /** Wall-of-sim-time budget; exceeding it fails the attempt with `timed-out`. */
  readonly timeLimitS: number
  /**
   * Bumped when the criterion parameters change (hold seconds, gate placement) so a
   * persisted `DrillResult` from an old tuning stays distinguishable (MCR-178).
   */
  readonly criteriaVersion: number
  /** The "action" shown on a pass. */
  readonly passText: string
  /**
   * Task-gap-action copy per gap. Partial because each criterion can only emit a
   * subset of gaps; validation requires an entry for every gap its criterion can emit.
   */
  readonly gapText: Partial<Record<GapCode, string>>
}

export interface Course {
  readonly id: string
  readonly drills: readonly Drill[]
}

/**
 * One recorded drill attempt. Additive, attempt-identified, versioned — persisted
 * under its own localStorage key (`results.ts`), never touching the lesson
 * `Progress` schema. `attemptId` makes recording idempotent (a double-feed or
 * StrictMode remount records once); `criteriaVersion` snapshots the tuning.
 */
export interface DrillResult {
  readonly drillId: DrillId
  readonly subSkill: SubSkillId
  readonly passed: boolean
  readonly simElapsedS: number
  readonly gap?: GapCode
  readonly criteriaVersion: number
  readonly attemptId: string
  /** epoch ms */
  readonly at: number
}
