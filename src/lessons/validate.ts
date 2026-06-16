import { clamp, pointOfSail } from '../sim'
import type { PointOfSail } from '../sim'
import { MANEUVERS } from '../diagrams/maneuvers'
import type { Checkpoint, Course, DiagramRef, Lesson } from './schema'

/**
 * Validation + normalization boundary. Authored content is treated as untrusted
 * input for its STRUCTURED fields (ids, diagram numbers, checkpoint shape) — the
 * MCR-173/204 review found every real bug at the prop entry points. Prose is
 * trusted author content and is not validated here.
 */

export interface ValidationError {
  readonly path: string
  readonly message: string
}

const isFiniteNum = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n)

/**
 * Clamp/finite-guard a diagram descriptor's numeric props so an authored typo
 * degrades to a safe render instead of a broken one (NaN → undefined → component
 * default; out-of-range → clamped). Mirrors ManeuverStepper's entry-clamp.
 */
export function normalizeDiagramRef(ref: DiagramRef): DiagramRef {
  switch (ref.type) {
    case 'points-of-sail':
      return {
        type: 'points-of-sail',
        initialWindRad: isFiniteNum(ref.initialWindRad) ? ref.initialWindRad : undefined,
        readOnly: ref.readOnly,
      }
    case 'trim':
      return {
        type: 'trim',
        windAngleRad: isFiniteNum(ref.windAngleRad) ? ref.windAngleRad : undefined,
        initialTrim: isFiniteNum(ref.initialTrim) ? clamp(ref.initialTrim, 0, 1) : undefined,
        readOnly: ref.readOnly,
      }
    case 'maneuver': {
      const len = MANEUVERS[ref.maneuver].frames.length
      return {
        type: 'maneuver',
        maneuver: ref.maneuver,
        initialFrame: isFiniteNum(ref.initialFrame)
          ? clamp(Math.floor(ref.initialFrame), 0, len - 1)
          : undefined,
      }
    }
  }
}

/**
 * Exhaustive runtime guard for the point-of-sail union: `Record<PointOfSail, true>`
 * forces every band to be a key, so the union growing without updating this map is
 * a compile error. `isPointOfSail` is the runtime "is this a real band?" check.
 */
const POINT_OF_SAIL: Record<PointOfSail, true> = {
  'no-go': true,
  'close-hauled': true,
  'close-reach': true,
  'beam-reach': true,
  'broad-reach': true,
  run: true,
}
const isPointOfSail = (b: string): b is PointOfSail => Object.prototype.hasOwnProperty.call(POINT_OF_SAIL, b)

/**
 * Validate authored tutor content. The tutor only ever runs on a WRONG answer, so
 * a trigger that is dangling, points at the correct answer, mismatches the question
 * kind, or is double-claimed is dead config that would silently never (or
 * ambiguously) fire — fail the build instead. Ladder rungs must be non-empty.
 */
function validateTutor(checkpoint: Checkpoint, at: string): ValidationError[] {
  const errs: ValidationError[] = []
  const q = checkpoint.question

  if (checkpoint.tutor) {
    for (const rung of ['hint', 'prompt', 'tell'] as const) {
      if (checkpoint.tutor[rung].trim().length === 0) {
        errs.push({ path: at, message: `tutor ladder ${rung} must be a non-empty string` })
      }
    }
    // `pump` is optional (the engine falls back to a default), but an authored
    // empty string would override that fallback with a blank coach line.
    if (checkpoint.tutor.pump !== undefined && checkpoint.tutor.pump.trim().length === 0) {
      errs.push({ path: at, message: 'tutor ladder pump, when present, must be a non-empty string' })
    }
  }

  const isChoice = q.kind === 'multiple-choice' || q.kind === 'identify'
  const optionIds = isChoice ? new Set(q.options.map((o) => o.id)) : null
  const correctOptionId = isChoice ? q.answerId : null
  const correctBand = q.kind === 'point-of-sail' ? pointOfSail(q.windRad) : null

  const claimedOptions = new Set<string>()
  const claimedBands = new Set<string>()

  for (const m of checkpoint.misconceptions ?? []) {
    const triggers = m.triggers
    if (!triggers) continue
    const mat = `${at}.misconception[${m.id}]`

    if (triggers.optionIds) {
      if (!isChoice) {
        errs.push({ path: mat, message: 'optionIds triggers only apply to multiple-choice / identify questions' })
      } else {
        for (const id of triggers.optionIds) {
          if (!optionIds || !optionIds.has(id)) {
            errs.push({ path: mat, message: `trigger optionId "${id}" is not one of the question options` })
          } else if (id === correctOptionId) {
            errs.push({ path: mat, message: `trigger optionId "${id}" is the correct answer; the tutor only runs on wrong answers` })
          }
          if (claimedOptions.has(id)) {
            errs.push({ path: mat, message: `trigger optionId "${id}" is claimed by more than one misconception` })
          } else {
            claimedOptions.add(id)
          }
        }
      }
    }

    if (triggers.bands) {
      if (q.kind !== 'point-of-sail') {
        errs.push({ path: mat, message: 'bands triggers only apply to point-of-sail questions' })
      } else {
        for (const band of triggers.bands as readonly string[]) {
          if (!isPointOfSail(band)) {
            errs.push({ path: mat, message: `trigger band "${band}" is not a valid point of sail` })
          } else if (band === correctBand) {
            errs.push({ path: mat, message: `trigger band "${band}" is the correct answer; the tutor only runs on wrong answers` })
          }
          if (claimedBands.has(band)) {
            errs.push({ path: mat, message: `trigger band "${band}" is claimed by more than one misconception` })
          } else {
            claimedBands.add(band)
          }
        }
      }
    }
  }

  return errs
}

function validateCheckpoint(checkpoint: Checkpoint, path: string): ValidationError[] {
  const errs: ValidationError[] = []
  const at = `${path}.checkpoint[${checkpoint.id}]`
  if (!checkpoint.id) errs.push({ path, message: 'checkpoint id is required' })
  const q = checkpoint.question
  if (q.kind === 'multiple-choice' || q.kind === 'identify') {
    const optionIds = new Set<string>()
    for (const opt of q.options) {
      if (!opt.id) errs.push({ path: at, message: 'option id is required' })
      else if (optionIds.has(opt.id)) errs.push({ path: at, message: `duplicate option id "${opt.id}"` })
      else optionIds.add(opt.id)
    }
    if (q.options.length === 0) errs.push({ path: at, message: 'choice question needs at least one option' })
    if (!optionIds.has(q.answerId)) {
      errs.push({ path: at, message: `answerId "${q.answerId}" is not one of the option ids` })
    }
  }
  // point-of-sail derives its graded answer from the sim via windRad — the one
  // checkpoint number that computes a correct answer. A non-finite windRad would
  // silently classify as 'run' (pointOfSail(NaN) falls through), so guard it here.
  if (q.kind === 'point-of-sail' && !Number.isFinite(q.windRad)) {
    errs.push({ path: at, message: 'point-of-sail windRad must be a finite number' })
  }
  errs.push(...validateTutor(checkpoint, at))
  return errs
}

/** Validate a single lesson in isolation (block-id uniqueness, required fields, checkpoint shape). */
export function validateLesson(lesson: Lesson): ValidationError[] {
  const errs: ValidationError[] = []
  const at = `lesson[${lesson.id}]`
  if (!lesson.id) errs.push({ path: at, message: 'lesson id is required' })
  if (!lesson.title) errs.push({ path: at, message: 'lesson title is required' })
  if (!isFiniteNum(lesson.order)) errs.push({ path: at, message: 'lesson order must be a finite number' })
  if (!lesson.objectives || lesson.objectives.length === 0) {
    errs.push({ path: at, message: 'lesson needs at least one objective' })
  }

  const blockIds = new Set<string>()
  for (const block of lesson.blocks) {
    const bat = `${at}.block[${block.id}]`
    if (!block.id) errs.push({ path: bat, message: 'block id is required' })
    else if (blockIds.has(block.id)) errs.push({ path: bat, message: `duplicate block id "${block.id}"` })
    else blockIds.add(block.id)
    if (block.kind === 'checkpoint') errs.push(...validateCheckpoint(block.checkpoint, bat))
  }
  return errs
}

/**
 * Validate a whole course: lesson-id + lesson-order + checkpoint-id uniqueness
 * across the course, `requires` referential integrity, and each lesson's own
 * rules. Returns every error found (not fail-fast) so authoring fixes land in
 * one pass.
 */
export function validateCourse(course: Course): ValidationError[] {
  const errs: ValidationError[] = []
  if (!course.id) errs.push({ path: 'course', message: 'course id is required' })

  const lessonIds = new Set<string>()
  const orders = new Set<number>()
  const checkpointIds = new Set<string>()

  for (const lesson of course.lessons) {
    const at = `lesson[${lesson.id}]`
    if (lessonIds.has(lesson.id)) errs.push({ path: at, message: `duplicate lesson id "${lesson.id}"` })
    else lessonIds.add(lesson.id)

    if (isFiniteNum(lesson.order)) {
      if (orders.has(lesson.order)) errs.push({ path: at, message: `duplicate lesson order ${lesson.order}` })
      else orders.add(lesson.order)
    }

    for (const block of lesson.blocks) {
      if (block.kind === 'checkpoint') {
        const cid = block.checkpoint.id
        if (checkpointIds.has(cid)) errs.push({ path: at, message: `duplicate checkpoint id "${cid}"` })
        else checkpointIds.add(cid)
      }
    }

    errs.push(...validateLesson(lesson))
  }

  // `requires` referential integrity (reserved field, but keep it honest).
  for (const lesson of course.lessons) {
    for (const req of lesson.requires ?? []) {
      if (!lessonIds.has(req)) {
        errs.push({ path: `lesson[${lesson.id}]`, message: `requires unknown lesson "${req}"` })
      }
    }
  }

  return errs
}

/** Convenience: throw on any validation error (used by the course assembler in dev). */
export function assertValidCourse(course: Course): Course {
  const errs = validateCourse(course)
  if (errs.length > 0) {
    const detail = errs.map((e) => `  ${e.path}: ${e.message}`).join('\n')
    throw new Error(`Invalid course "${course.id}":\n${detail}`)
  }
  return course
}
