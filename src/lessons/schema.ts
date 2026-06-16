import type { ReactNode } from 'react'
import type { PointOfSail } from '../sim'

/**
 * Lesson content + progress schema — the forward-compatibility contract four
 * downstream issues bind to (MCR-174 tutor, MCR-172 drills, MCR-180 unlock,
 * MCR-178 mastery). See docs/plans/plan-2026-06-14-lessons-engine.md.
 *
 * ID-STABILITY CONTRACT: every id below (course / lesson / block / checkpoint /
 * option / drill) is a STABLE key — progress and mastery persist against them.
 * Treat ids like the sim's telemetry event names: never rename a shipped id.
 * Reorder freely (`order` is presentation only); rename never.
 *
 * Constraints: `erasableSyntaxOnly` (no enums — literal unions only) and
 * `verbatimModuleSyntax` (type-only imports). Content modules author this as
 * DATA; the schema carries no behavior.
 */

export type CourseId = string
export type LessonId = string
export type BlockId = string
export type CheckpointId = string
export type OptionId = string
export type DrillId = string

/**
 * Sub-skills a drill can target. Reserved typed contract: MCR-172 owns the
 * drill runtime and finalizes this set. Seeded from the PRD launch set + the
 * sub-skills lessons 1–3 reference. A bare string would let lessons, drills,
 * mastery, and the tutor drift — keep it a closed union.
 */
export type SubSkillId =
  | 'boat-tour'
  | 'find-the-wind'
  | 'hold-close-hauled'
  | 'points-of-sail-ladder'
  | 'escape-irons'
  | 'tack-through-gate'
  | 'jibe-through-gate'

/**
 * A diagram a lesson embeds, referenced by typed descriptor (not raw JSX) so it
 * is validatable and the renderer can finite-guard authored numbers. Maps to the
 * existing src/diagrams components. Note `maneuver` has NO readOnly — the
 * ManeuverStepper is stepper-only; locking is wheel/trim only.
 */
export type DiagramRef =
  | { readonly type: 'points-of-sail'; readonly initialWindRad?: number; readonly readOnly?: boolean }
  | { readonly type: 'trim'; readonly windAngleRad?: number; readonly initialTrim?: number; readonly readOnly?: boolean }
  | { readonly type: 'maneuver'; readonly maneuver: 'tack' | 'jibe'; readonly initialFrame?: number }

export interface CheckpointOption {
  readonly id: OptionId
  readonly label: ReactNode
}

/**
 * The question a checkpoint poses. Renderers MUST switch exhaustively with a
 * safe fallback so a future EMT/tutor kind (MCR-174) never crashes v1.
 * - multiple-choice / identify: answer is a STABLE option id, never an array
 *   index (reordering options must not change saved answers or review cards).
 * - point-of-sail: the correct band is DERIVED from the sim (single source of
 *   truth), never an authored degree table.
 */
export type CheckpointQuestion =
  | { readonly kind: 'multiple-choice'; readonly options: readonly CheckpointOption[]; readonly answerId: OptionId }
  | { readonly kind: 'point-of-sail'; readonly windRad: number }
  | { readonly kind: 'identify'; readonly options: readonly CheckpointOption[]; readonly answerId: OptionId }

/**
 * AutoTutor EMT (Expectation-Misconception Tailored) slots — finalized by MCR-174.
 * All fields are optional and additive: the existing `{id, text}` content stays
 * valid, and the tutor engine reads the new ones. Authored tutor text is
 * SERIALIZABLE STRINGS, never JSX (KTD-7) — the same shape a live LLM tutor
 * (MCR-181) emits, and the boundary that keeps the strategy pluggable.
 */

/** A rung of the Socratic ladder. Literal union (no enum) per `erasableSyntaxOnly`. */
export type TutorRung = 'pump' | 'hint' | 'prompt' | 'tell'

/**
 * The authored Socratic ladder for a checkpoint: one rung is served per wrong
 * attempt, climbing toward the expectation. `pump` defaults to "What makes you
 * say that?" when omitted; `tell` is the floor (the answer is revealed only here,
 * reached only by climbing — never a one-click bottom-out).
 */
export interface TutorLadder {
  readonly pump?: string
  readonly hint: string
  readonly prompt: string
  readonly tell: string
}

/** The wrong answers that reveal a misconception. One kind applies per question kind. */
export interface MisconceptionTriggers {
  readonly optionIds?: readonly OptionId[]
  readonly bands?: readonly PointOfSail[]
}

export interface Expectation {
  readonly id: string
  readonly text: string
}

/**
 * A known wrong idea. `triggers` binds it to the wrong answer(s) that reveal it
 * (STABLE option ids / sim bands, never an array index); a matching wrong answer
 * gets `remediation` at the hint/prompt rung. When two misconceptions could match
 * the same answer, first-in-array wins (validation forbids the overlap).
 */
export interface Misconception {
  readonly id: string
  readonly text: string
  readonly triggers?: MisconceptionTriggers
  readonly remediation?: string
}

export interface Checkpoint {
  readonly id: CheckpointId
  readonly prompt: ReactNode
  readonly question: CheckpointQuestion
  readonly expectations?: readonly Expectation[]
  readonly misconceptions?: readonly Misconception[]
  /** Presence enables the Socratic ladder UI; absence keeps single-shot Check/retry. */
  readonly tutor?: TutorLadder
}

export interface DrillRef {
  readonly id: DrillId
  readonly subSkill: SubSkillId
  readonly label: ReactNode
}

export type LessonBlock =
  | { readonly kind: 'prose'; readonly id: BlockId; readonly body: ReactNode; readonly margin?: ReactNode }
  | { readonly kind: 'diagram'; readonly id: BlockId; readonly diagram: DiagramRef; readonly caption?: ReactNode }
  | { readonly kind: 'checkpoint'; readonly id: BlockId; readonly checkpoint: Checkpoint }
  | { readonly kind: 'drill'; readonly id: BlockId; readonly drill: DrillRef }

export interface Lesson {
  readonly id: LessonId
  /** Presentation order only. Never a dependency graph — MCR-180 gates on `requires`. */
  readonly order: number
  readonly title: string
  readonly subtitle?: string
  readonly objectives: readonly string[]
  readonly blocks: readonly LessonBlock[]
  /** Reserved prerequisite lessons → MCR-180 unlock gating. Unused in v1. */
  readonly requires?: readonly LessonId[]
}

export interface Course {
  readonly id: CourseId
  readonly version: number
  readonly lessons: readonly Lesson[]
}

// --- Persisted progress (localStorage) ---

export type LessonStatus = 'not-started' | 'in-progress' | 'complete'

/**
 * One recorded attempt at a checkpoint. `correctAtTime` captures the canonical
 * correct answer (option id, or point-of-sail band) AS OF this attempt, so a
 * later content/classifier change never rewrites history. MCR-178 (mastery) and
 * MCR-176/177 (review cards) read these directly.
 */
export interface CheckpointAttempt {
  readonly selectedId?: OptionId
  readonly correctAtTime: string
  readonly correct: boolean
  /** epoch ms */
  readonly at: number
  /**
   * The deepest tutor rung reached this session at the moment of this attempt.
   * Additive + optional, so `PROGRESS_VERSION` stays 1 and pre-existing persisted
   * data (which omits it) stays valid. MCR-178 reads it to tell an earned-correct
   * from a told-after-`tell` answer; undefined when the checkpoint has no tutor or
   * was answered correctly on the first try.
   */
  readonly tutorRung?: TutorRung
}

export interface CheckpointProgress {
  readonly attempts: readonly CheckpointAttempt[]
}

export interface LessonProgress {
  readonly status: LessonStatus
  readonly completedAt?: number
  readonly lastVisitedAt: number
  readonly checkpoints: Readonly<Record<CheckpointId, CheckpointProgress>>
}

/** Current persisted-progress schema version. Bump → add a migration in progress.ts. */
export const PROGRESS_VERSION = 1

export interface Progress {
  readonly version: number
  readonly courseId: CourseId
  readonly courseVersion: number
  readonly lessons: Readonly<Record<LessonId, LessonProgress>>
}
