import { len, sub } from '../sim'
import type { PointOfSail } from '../sim'
import type { Drill, DrillCriteria, GapCode } from './schema'

/**
 * Validation boundary for authored drills — the analog of `lessons/validate.ts`.
 * Authored content computes a graded outcome, so the inputs that drive it are
 * untrusted: a coincident gate, a band that's also a fail band, or a missing
 * gap-copy entry would silently misgrade or render blank. Fail the build instead.
 */

export interface ValidationError {
  readonly path: string
  readonly message: string
}

/** Exhaustive runtime membership guard for the point-of-sail union. */
const POINT_OF_SAIL: Record<PointOfSail, true> = {
  'no-go': true,
  'close-hauled': true,
  'close-reach': true,
  'beam-reach': true,
  'broad-reach': true,
  run: true,
}
const isPointOfSail = (b: string): b is PointOfSail => Object.prototype.hasOwnProperty.call(POINT_OF_SAIL, b)

/** Every gap a criterion can actually emit — validation requires copy for each. */
export function emittableGaps(criteria: DrillCriteria): GapCode[] {
  if (criteria.kind === 'hold-band') {
    return criteria.failOn.length > 0 ? ['drifted-to-no-go', 'timed-out'] : ['timed-out']
  }
  const wrong: GapCode = criteria.afterManeuver === 'tack' ? 'tried-to-jibe-not-tack' : 'tried-to-tack-not-jibe'
  return ['crossed-without-maneuvering', 'maneuvered-but-missed-gate', 'stalled-in-the-turn', wrong, 'timed-out']
}

function validateCriteria(criteria: DrillCriteria, at: string): ValidationError[] {
  const errs: ValidationError[] = []
  if (criteria.kind === 'hold-band') {
    if (!isPointOfSail(criteria.band)) errs.push({ path: at, message: `hold-band band "${criteria.band}" is not a point of sail` })
    if (criteria.seconds <= 0) errs.push({ path: at, message: 'hold-band seconds must be > 0' })
    for (const b of criteria.failOn as readonly string[]) {
      if (!isPointOfSail(b)) errs.push({ path: at, message: `failOn band "${b}" is not a point of sail` })
    }
    if (criteria.failOn.includes(criteria.band)) {
      errs.push({ path: at, message: `hold-band band "${criteria.band}" is also a failOn band (contradiction)` })
    }
  } else {
    const { gate } = criteria
    if (len(sub(gate.a, gate.b)) < 1e-6) errs.push({ path: at, message: 'cross-gate gate endpoints are coincident' })
    if (len(gate.through) < 1e-6) errs.push({ path: at, message: 'cross-gate gate.through has no direction' })
    if (criteria.controlledSteps <= 0) errs.push({ path: at, message: 'cross-gate controlledSteps must be > 0' })
    if (criteria.minSpeed <= 0) errs.push({ path: at, message: 'cross-gate minSpeed must be > 0' })
  }
  return errs
}

export function validateDrill(drill: Drill): ValidationError[] {
  const errs: ValidationError[] = []
  const at = `drill[${drill.id}]`
  if (!drill.id) errs.push({ path: 'drill', message: 'drill id is required' })
  if (!drill.title) errs.push({ path: at, message: 'drill title is required' })
  if (!drill.objective) errs.push({ path: at, message: 'drill objective is required' })
  if (!drill.passText) errs.push({ path: at, message: 'drill passText is required' })
  if (!Number.isFinite(drill.timeLimitS) || drill.timeLimitS <= 0) {
    errs.push({ path: at, message: 'drill timeLimitS must be a positive number' })
  }
  if (!Number.isFinite(drill.criteriaVersion)) errs.push({ path: at, message: 'drill criteriaVersion must be a number' })

  errs.push(...validateCriteria(drill.criteria, at))

  // Every gap the criterion can emit must have non-empty task-gap-action copy.
  for (const gap of emittableGaps(drill.criteria)) {
    const copy = drill.gapText[gap]
    if (!copy || copy.trim().length === 0) {
      errs.push({ path: at, message: `gapText is missing copy for "${gap}"` })
    }
  }
  return errs
}

export function validateDrills(drills: readonly Drill[]): ValidationError[] {
  const errs: ValidationError[] = []
  const ids = new Set<string>()
  for (const drill of drills) {
    if (ids.has(drill.id)) errs.push({ path: `drill[${drill.id}]`, message: `duplicate drill id "${drill.id}"` })
    else ids.add(drill.id)
    errs.push(...validateDrill(drill))
  }
  return errs
}

/**
 * Throwing wrapper for module-load enforcement — the analog of
 * `lessons/validate.ts#assertValidCourse`. Invalid authored drills fail fast in
 * dev/test/prod instead of silently misgrading at runtime.
 */
export function assertValidDrills(drills: readonly Drill[]): readonly Drill[] {
  const errs = validateDrills(drills)
  if (errs.length > 0) {
    const detail = errs.map((e) => `  ${e.path}: ${e.message}`).join('\n')
    throw new Error(`Invalid drills:\n${detail}`)
  }
  return drills
}
