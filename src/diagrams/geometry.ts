import { clamp, pointOfSail, toRad, wrapAngle, type PointOfSail } from '../sim'

/**
 * Pure geometry + angle helpers shared by the lesson diagrams. All angle math
 * is quarantined here and unit-tested (the project's named bug class is
 * frame-convention sign errors), so the SVG components stay thin.
 *
 * Angle convention matches the sim: 0 = straight up (the boat's bow / north),
 * POSITIVE = clockwise, measured in radians. SVG's y-axis grows downward, so
 * "up" is a smaller y.
 */

export interface Point {
  readonly x: number
  readonly y: number
}

/** Polar (angle from up, +clockwise) → an SVG point at `radius` from `center`. */
export const polarToSvg = (angleRad: number, radius: number, center: Point): Point => ({
  x: center.x + radius * Math.sin(angleRad),
  y: center.y - radius * Math.cos(angleRad),
})

/**
 * Inverse of polarToSvg's direction: an SVG vector from the center (dx to the
 * right, dy downward) → its angle (0 = up, +clockwise). Used to turn a pointer
 * position into a wind angle.
 */
export const svgVectorToAngle = (dx: number, dy: number): number => Math.atan2(dx, -dy)

export interface BandSector {
  readonly band: PointOfSail
  /** Inclusive start angle off the bow (rad), 0 = head to wind. */
  readonly startRad: number
  /** End angle off the bow (rad). */
  readonly endRad: number
}

/**
 * Derive the point-of-sail band sectors across the starboard half [0, PI] by
 * sampling the sim's `pointOfSail`. The sim owns the band thresholds (its
 * private constants), so deriving sectors this way keeps the wheel in lockstep
 * with the boat the learner sails — change a sim threshold and the sectors move,
 * with nothing re-hardcoded here. Mirror across the centerline for the port half.
 */
export const bandSectors = (stepRad: number = toRad(0.5)): BandSector[] => {
  const sectors: BandSector[] = []
  let start = 0
  let band = pointOfSail(0)
  for (let a = stepRad; a <= Math.PI + 1e-9; a += stepRad) {
    const here = pointOfSail(Math.min(a, Math.PI))
    if (here !== band) {
      sectors.push({ band, startRad: start, endRad: a })
      start = a
      band = here
    }
  }
  sectors.push({ band, startRad: start, endRad: Math.PI })
  return sectors
}

/** Classify a wind angle off the bow (signed rad, + = starboard) — delegates to the sim. */
export const pointOfSailAt = (twaRad: number): PointOfSail => pointOfSail(twaRad)

/**
 * The points-of-sail wheel's core interaction, pure: a pointer vector from the
 * wheel center → the wind angle off the bow + its point of sail. The marker is
 * constrained to the rim by the caller (radius fixed); only the angle varies.
 */
export const windReadingFromPointer = (dx: number, dy: number): { angleRad: number; band: PointOfSail } => {
  const angleRad = wrapAngle(svgVectorToAngle(dx, dy))
  return { angleRad, band: pointOfSail(angleRad) }
}

/** Clamp a trim value to its range (default 0 eased .. 1 sheeted hard). */
export const clampTrim = (value: number, min = 0, max = 1): number => clamp(value, min, max)

export { clamp, wrapAngle, type PointOfSail }
