import { clamp, NO_GO_HALF_ANGLE_RAD, toRad } from '../sim'

/**
 * Trim teaching model for the live trim diagram. This is deliberately a
 * SIMPLIFIED teaching model, NOT the sim's full aerodynamic force model: it
 * captures the two lessons a beginner needs — (1) head-to-wind you can't make
 * the sail draw at all (in irons), and (2) "ease until it luffs, then trim in
 * until it just stops." It reuses the sim's NO_GO_HALF_ANGLE_RAD for (1) so the
 * diagram and the simulator agree on where the no-go zone is. Over-trim stall is
 * out of this simple model (a deferred refinement).
 */

export type SailState = 'attached' | 'luffing'

/** Boom angle off centerline at full ease (boom out near the shrouds). */
export const BOOM_MAX_RAD = toRad(90)
/** Boom angle off centerline sheeted hard (near centerline). */
export const BOOM_MIN_RAD = toRad(10)
/** Grace band: how far inside the wind angle the boom may sit before it luffs. */
const LUFF_GRACE_RAD = toRad(12)

/** Boom angle (rad off centerline) for a trim value: 0 = fully eased, 1 = hard. */
export const boomAngleForTrim = (trim: number): number => {
  // A non-finite trim (e.g. a malformed lesson prop) falls back to fully eased
  // rather than poisoning the SVG coords with NaN.
  const t = Number.isFinite(trim) ? clamp(trim, 0, 1) : 0
  return BOOM_MAX_RAD + (BOOM_MIN_RAD - BOOM_MAX_RAD) * t
}

/**
 * Classify the sail as drawing (attached) or luffing for a wind angle off the
 * bow and a trim setting. Luffs when head-to-wind (within the sim's no-go zone)
 * or when the boom is eased past the wind (beyond `windAngle - grace`); draws
 * otherwise. Sign-independent (port = starboard).
 */
export const sailState = (windAngleRad: number, trim: number): SailState => {
  if (!Number.isFinite(windAngleRad)) return 'luffing' // malformed input → safe (not-drawing) state
  const wind = Math.abs(windAngleRad)
  if (wind < NO_GO_HALF_ANGLE_RAD) return 'luffing' // in irons — can't fill at any trim
  return boomAngleForTrim(trim) > wind - LUFF_GRACE_RAD ? 'luffing' : 'attached'
}

/**
 * Leeward side the boom swings to for a wind angle off the bow: -1 = port,
 * +1 = starboard, 0 = centered. Wind from starboard (+) pushes the boom to
 * port; head-to-wind (inside the no-go zone) there is no leeward side, so the
 * boom flogs on the centerline. Sign math is quarantined + unit-tested here —
 * the project's named bug class.
 */
export const boomSideForWind = (windAngleRad: number): -1 | 0 | 1 => {
  if (!Number.isFinite(windAngleRad) || Math.abs(windAngleRad) < NO_GO_HALF_ANGLE_RAD) return 0
  return windAngleRad > 0 ? -1 : 1
}
