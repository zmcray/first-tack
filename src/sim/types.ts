import type { Vec2 } from './vec'

/**
 * Conventions (settled in docs/plans/2026-06-12-001, PRD open question #1):
 * - SI units everywhere: meters, seconds, radians, kilograms, Newtons.
 * - World frame: X = east, Y = north.
 * - heading: radians, 0 = north, POSITIVE CLOCKWISE (compass convention).
 *   forward(h) = (sin h, cos h); starboard(h) = (cos h, -sin h).
 * - Wind is stored as the direction it blows FROM (compass radians).
 * - Body frame: u = surge (+forward), v = sway (+starboard), r = yaw rate (+clockwise).
 * - Signed wind angles measured from the bow: positive = wind from the starboard side.
 * - heel: radians, sign follows sail side force (+ = heeled to starboard).
 */

export interface BoatState {
  readonly pos: Vec2
  readonly heading: number
  readonly u: number
  readonly v: number
  readonly r: number
  readonly heel: number
  /**
   * Passive yaw moment the helm has "trimmed out" (Nm, +clockwise). A slow
   * low-pass of the sail-lead + heel weather-helm moment: whatever those hold
   * steady at is absorbed here and cancelled in the yaw budget, so a boat with
   * a centered rudder and untouched sheets holds its course. Only CHANGES in
   * trim or heel steer — the free-sail contract (no perpetual weather-helm
   * drift), standing in for a real helmsman's constant micro-corrections.
   */
  readonly helmTrim: number
  /** Simulation time in seconds since start. */
  readonly t: number
}

export interface Controls {
  /** -1 (full port helm) .. +1 (full starboard helm). Positive yaws the bow to starboard. */
  readonly rudder: number
  /** 0 = fully eased .. 1 = sheeted hard. */
  readonly mainSheet: number
  /** 0 = fully eased .. 1 = sheeted hard. */
  readonly jibSheet: number
}

export interface Environment {
  readonly windSpeedMs: number
  /** Direction the wind blows FROM, compass radians (0 = from north). */
  readonly windFromRad: number
}

export interface SailParams {
  readonly areaM2: number
  /** Boom angle off centerline when sheeted hard. */
  readonly boomMinRad: number
  /** Boom angle off centerline when fully eased. */
  readonly boomMaxRad: number
}

export interface SimParams {
  readonly massKg: number
  readonly yawInertia: number
  readonly rhoAir: number
  readonly rhoWater: number
  readonly main: SailParams
  readonly jib: SailParams
  readonly keelAreaM2: number
  /** Forward lateral-resistance station from the CG (+forward, m). */
  readonly lateralResistanceForeLeverM: number
  /** Aft lateral-resistance station from the CG (-aft, m). */
  readonly lateralResistanceAftLeverM: number
  /** Fraction of keelAreaM2 assigned to the forward station (0..1). */
  readonly lateralResistanceForeFraction: number
  /** Height of the rig's center of effort above the waterline, for heel torque. */
  readonly ceHeightM: number
  /** Metacentric height proxy for righting moment. */
  readonly gmMeters: number
  readonly hullDragLinear: number
  readonly hullDragQuad: number
  readonly swayDragLinear: number
  readonly swayDragQuad: number
  /** Rudder blade area (m^2); drives both steering lift and hard-over drag. */
  readonly rudderAreaM2: number
  /** Distance the blade sits aft of the CG (m); moment arm AND the lever the
   *  yaw rate acts through in the blade's local flow (v - r*lever). */
  readonly rudderLeverM: number
  readonly maxRudderRad: number
  /** Main CE lead about the keel (m, NEGATIVE = aft): sheeted main rounds up. */
  readonly mainCeLeverM: number
  /** Jib CE lead about the keel (m, positive = forward): jib bears away. */
  readonly jibCeLeverM: number
  /** Yaw moment per radian of heel, turning the bow toward the wind. */
  readonly weatherHelmCoeff: number
  /** Time constant (s) for helmTrim to absorb a steady passive yaw moment. */
  readonly helmTrimTauS: number
  /**
   * Extra yaw damping (Nm per rad/s) that fades in as the rudder returns to
   * center. With helmTrim it closes the course-keeping loop: a hands-off boat
   * stops swinging instead of wandering, while a deflected rudder gets the
   * undamped yaw momentum that carries a tack through the eye.
   */
  readonly helmHoldYawDamp: number
  /** Rudder command scale where the smooth course-hold assist is half strength. */
  readonly helmHoldRudderScale: number
  readonly yawDampLinear: number
  readonly yawDampQuad: number
  readonly heelMaxRad: number
  readonly heelTauS: number
  /**
   * Point-of-sail heel falloff (by |TWA|). Heel is full at or forward of
   * `heelFalloffStartRad` (close-hauled .. beam) and fades linearly to zero by
   * `heelFalloffEndRad`, so broad reaches and runs stay nearly flat even with
   * the sails sheeted in — heel tracks point of sail, not over-sheet stall.
   */
  readonly heelFalloffStartRad: number
  readonly heelFalloffEndRad: number
}

export interface SailForceResult {
  /** Force in body frame: x = surge, y = sway (N). */
  readonly force: Vec2
  /** Effective angle of attack (rad) after boom angle; negative = eased past the wind. */
  readonly alpha: number
  /**
   * True when alpha sits at or below the luff grace band (~1.7deg): the sail
   * flutters. A sail can luff while still carrying residual drive inside the
   * band. The authoritative whole-boat flag (with wind gate) is SimFrame.luffing.
   */
  readonly luffing: boolean
  /** 0..1 leading-edge under-trim/luff severity. Continuous across the soft
   * camber-attachment band so cloth and telltales can react before total luff. */
  readonly luffSeverity: number
  /** 0..1 high-alpha separation severity. Drives the leeward telltale and
   * depowers the rendered cloth progressively beyond aerodynamic stall. */
  readonly stallSeverity: number
  /**
   * Attached-flow fraction (0..1): 1 below stall, fading to 0 through the
   * stall blend, 0 when luffing/backed. Weights the sail's lead yaw moment —
   * the CE lever models attached LIFT; a stalled or flogging sail's drag acts
   * near the rig's geometric center, close to the CLR, and steers nothing.
   */
  readonly attachment: number
  /**
   * 0..1 how much the SEPARATED flow is still pressing the cloth as a drag
   * surface. Fades in past ~45deg alpha, so it is 0 on any upwind trim and 1 on
   * a deep reach or run, where the sail stops being a wing and becomes a
   * parachute. Distinct from `attachment`: a run has zero attached flow yet a
   * rock-solid, fully-pressed sail.
   *
   * This exists because stall severity alone cannot tell the renderer whether a
   * separated sail is FLOGGING or DRAWING. Without it, cloth flutter and the
   * leeward telltale read "you are luffing" permanently downwind, where no trim
   * setting can change them (a boom capped at 85deg cannot chase a 133deg
   * apparent wind) — the sailor is told they are wrong with no way to be right.
   */
  readonly dragPressure: number
}

/**
 * Visual rig geometry for the renderer: signed rest angles of the spars,
 * derived from the same boom math the force model uses (one source of truth).
 * Lives on SimFrame, NOT on SailForceResult, so aerodynamic output and visual
 * pose stay separate concerns. + = spar lies over the starboard side.
 */
export interface RigPose {
  /** Main boom angle off centerline, signed rad (+ = over starboard). */
  readonly mainBoomRad: number
  /** Jib clew angle off centerline, signed rad (+ = over starboard). */
  readonly jibBoomRad: number
}

export interface Readouts {
  readonly speedKn: number
  readonly headingDeg: number
  readonly heelDeg: number
  readonly leewayDeg: number
  /** True wind angle, signed degrees from the bow (+ = from starboard). */
  readonly twaDeg: number
  readonly twsKn: number
  /** Apparent wind angle, signed degrees from the bow (+ = from starboard). */
  readonly awaDeg: number
  readonly awsKn: number
  /** Velocity made good toward the wind source (positive = gaining upwind). */
  readonly vmgKn: number
  readonly luffing: boolean
}
