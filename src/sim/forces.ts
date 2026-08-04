import { dynamicPressure, KEEL_PROFILE, liftingFoil, RUDDER_PROFILE, SAIL_PROFILE, type FoilProfile } from './foil'
import type { BoatState, SailForceResult, SailParams, SimParams } from './types'
import type { RelativeWind } from './wind'
import { add, clamp, perp, scale, toRad, vec, wrapAngle, ZERO, type Vec2 } from './vec'

/** Grace band: alpha at or below this still counts as luffing (sail flutter). */
const LUFF_ALPHA_RAD = 0.03
const MIN_FLOW_MS = 0.05
/**
 * Flogging-sail + rig drag coefficient when the sail is luffing or backed
 * (alpha <= 0). A luffing sail makes no DRIVE, but the thrashing cloth and the
 * rig still present drag to the wind, pushing the boat downwind. Head-to-wind
 * that is pure sternway, so a boat caught in irons gathers backward way and can
 * steer out (the rudder moment reverses under sternway) instead of sitting
 * pinned forever — realistic, and it sharpens the no-go lesson: point too high
 * and you don't just stall, you go backward. Small, so it never rivals the
 * attached-flow drive of a trimmed sail. Kept low so the stalled boat's drift
 * stays below the curriculum's "cannot make way" bar (0.4 m/s at 15deg off the
 * wind) — the weathervane below, not sternway, is what actually escapes irons.
 */
const LUFF_DRAG_COEFF = 0.06
/**
 * Low-alpha camber fade: a soft cambered sail cannot hold attached flow at
 * tiny angles of attack — the luff back-winds and lift collapses well before
 * geometric alpha 0. Attached lift ramps in quadratically over this band, so
 * pinching to ~15deg off the wind yields flutter and leeway, not drive: the
 * no-go zone emerges from the cloth, not from a scripted wedge.
 */
const CAMBER_FADE_RAD = toRad(16)

const smoothstep = (edge0: number, edge1: number, value: number): number => {
  const t = clamp((value - edge0) / (edge1 - edge0), 0, 1)
  return t * t * (3 - 2 * t)
}

/** Below this true wind there is nothing to luff against; shared by SimFrame. */
export const MIN_WIND_FOR_LUFF = 0.5

/**
 * Force of a flow on a foil, decomposed in the body frame.
 *
 * `flowFromAngle` is the signed angle the flow comes FROM, measured off the
 * bow (+ = starboard side). Drag acts along the flow direction; lift is
 * perpendicular, signed so it drives the boat away from the flow side
 * (forward on a reach). This single formulation serves sails and keel alike.
 * Callers guard flow speed; at alpha 0 the profile's cd0 still applies
 * (parasite drag), which keeps the force continuous through zero leeway.
 */
const foilForce = (
  flowFromAngle: number,
  alpha: number,
  q: number,
  profile: FoilProfile,
): Vec2 => {
  const { cl, cd } = liftingFoil(alpha, profile)
  const from = vec(Math.cos(flowFromAngle), Math.sin(flowFromAngle))
  const flowDir = scale(from, -1)
  const liftDir = scale(perp(flowDir), Math.sign(flowFromAngle) || 1)
  return add(scale(liftDir, q * cl), scale(flowDir, q * cd))
}

/**
 * Boom angle limit (unsigned, off centerline) for a sheet setting. Sheet 0
 * fully eased -> boomMaxRad; sheet 1 hard -> boomMinRad. The single source for
 * both the aerodynamic angle of attack and the rendered boom pose.
 */
export const boomAngleForSheet = (sheet: number, sail: SailParams): number => {
  const s = clamp(sheet, 0, 1)
  return sail.boomMaxRad + (sail.boomMinRad - sail.boomMaxRad) * s
}

/**
 * Signed boom rest angle for rendering (+ = boom over the starboard side).
 * The boom lies to LEEWARD: apparent wind from starboard (angleRad > 0) drives
 * the boom to port (negative), matching the sail's side force. When the sail is
 * filled the boom sits at the sheet limit; when luffing (wind forward of the
 * limit) it weathervanes toward the apparent-wind line (magnitude = |angle|),
 * which stays continuous as the bow crosses the eye of the wind during a tack.
 */
export const boomRender = (apparent: RelativeWind, sheet: number, sail: SailParams): number => {
  const limit = boomAngleForSheet(sheet, sail)
  const mag = Math.min(limit, Math.abs(apparent.angleRad))
  return -Math.sign(apparent.angleRad) * mag
}

/** Apparent wind angle where the rig starts working as a drag surface (a beam reach). */
const DRAG_PRESSURE_ONSET_RAD = toRad(90)
/** ...and where it is purely one (a broad reach and deeper). */
const DRAG_PRESSURE_FULL_RAD = toRad(120)

/**
 * How much the rig is working as a drag surface rather than a wing (0..1),
 * keyed on the POINT OF SAIL — not on alpha. Upwind it is 0, so an over-trimmed
 * close-hauled sail still stalls visibly (that is the teaching cue). Past a beam
 * reach it ramps to 1, because there the flow is separated by definition and the
 * cloth is pressed solid however you trim it.
 *
 * Keying this on alpha does not work: at the screenshot's 133deg apparent, a
 * FULLY EASED main sits at only ~47deg alpha — the least-stalled trim available
 * — so an alpha threshold flags the correct trim as the worst one.
 */
export const dragSurfacePressure = (apparentAngleRad: number): number =>
  clamp(
    (Math.abs(apparentAngleRad) - DRAG_PRESSURE_ONSET_RAD) /
      (DRAG_PRESSURE_FULL_RAD - DRAG_PRESSURE_ONSET_RAD),
    0,
    1,
  )

/**
 * Sail force in body frame. The sheet maps to a boom angle limit; effective
 * angle of attack is the apparent wind angle minus the boom angle. Easing
 * past the wind luffs the sail (alpha <= 0, zero force). Heel scales the
 * projected area by cos(heel).
 */
export const sailForce = (
  apparent: RelativeWind,
  sheet: number,
  sail: SailParams,
  rhoAir: number,
  heelRad: number,
): SailForceResult => {
  const boom = boomAngleForSheet(sheet, sail)
  const alpha = Math.abs(apparent.angleRad) - boom
  const luffing = alpha <= LUFF_ALPHA_RAD
  if (apparent.speed < MIN_FLOW_MS) {
    // No flow over the sail at all: nothing to drive AND nothing to luff against.
    return {
      force: ZERO,
      alpha,
      luffing: false,
      luffSeverity: 0,
      stallSeverity: 0,
      attachment: 0,
      dragPressure: 0,
    }
  }
  const luffSeverity = 1 - smoothstep(LUFF_ALPHA_RAD, CAMBER_FADE_RAD, Math.max(alpha, 0))
  const stallSeverity = smoothstep(
    SAIL_PROFILE.stallRad,
    SAIL_PROFILE.stallRad + SAIL_PROFILE.blendRad,
    alpha,
  )
  // The 0.3 floor only binds if heelMaxRad ever exceeds ~72.5deg (cos 35deg
  // is 0.82 under DEFAULT_PARAMS); it guards future knockdown-capable params.
  const area = sail.areaM2 * Math.max(Math.cos(heelRad), 0.3)
  const q = dynamicPressure(rhoAir, area, apparent.speed)
  if (alpha <= 0) {
    // Eased past the wind / backed: no lift, but the flogging cloth + rig drag
    // along the flow push the boat downwind (pure sternway head-to-wind), so the
    // boat is never permanently stuck in irons. See LUFF_DRAG_COEFF.
    const from = vec(Math.cos(apparent.angleRad), Math.sin(apparent.angleRad))
    const flowDir = scale(from, -1)
    return {
      force: scale(flowDir, q * LUFF_DRAG_COEFF),
      alpha,
      luffing: true,
      luffSeverity: 1,
      stallSeverity: 0,
      attachment: 0,
      dragPressure: 0, // genuinely flogging: nothing is holding this cloth
    }
  }
  const fade = Math.min(alpha / CAMBER_FADE_RAD, 1) ** 2
  const profile = fade < 1 ? { ...SAIL_PROFILE, attachedClScale: SAIL_PROFILE.attachedClScale * fade } : SAIL_PROFILE
  const attachment = fade * (1 - clamp((alpha - SAIL_PROFILE.stallRad) / SAIL_PROFILE.blendRad, 0, 1))
  return {
    force: foilForce(apparent.angleRad, alpha, q, profile),
    alpha,
    luffing,
    luffSeverity,
    stallSeverity,
    attachment,
    dragPressure: dragSurfacePressure(apparent.angleRad),
  }
}

/**
 * Keel + hull lateral resistance as a foil in water. The "flow" is the
 * water moving past the hull: it comes FROM the direction the boat moves
 * toward, so its from-angle in the body frame is atan2(v, u) and the angle
 * of attack is the leeway angle itself.
 */
const lateralResistanceStation = (
  state: BoatState,
  leverM: number,
  areaM2: number,
  params: SimParams,
): { readonly force: Vec2; readonly moment: number } => {
  const localV = state.v + state.r * leverM
  const speed = Math.hypot(state.u, localV)
  if (speed < MIN_FLOW_MS) return { force: ZERO, moment: 0 }
  const flowFromAngle = Math.atan2(localV, state.u)
  const alpha = Math.abs(flowFromAngle)
  const q = dynamicPressure(params.rhoWater, areaM2, speed)
  const force = foilForce(flowFromAngle, alpha, q, KEEL_PROFILE)
  return { force, moment: leverM * force.y }
}

interface LateralResistanceResult {
  readonly force: Vec2
  readonly moment: number
}

/**
 * Keel/hull lateral resistance split across fore and aft stations. A yawing
 * hull creates opposite local leeway at the stations, so their moments oppose
 * rotation without a command-gated damping switch. At zero yaw the two area
 * shares sum to the original single keel force.
 */
const lateralResistanceForce = (state: BoatState, params: SimParams): LateralResistanceResult => {
  const foreFraction = clamp(params.lateralResistanceForeFraction, 0, 1)
  const fore = lateralResistanceStation(
    state,
    params.lateralResistanceForeLeverM,
    params.keelAreaM2 * foreFraction,
    params,
  )
  const aft = lateralResistanceStation(
    state,
    params.lateralResistanceAftLeverM,
    params.keelAreaM2 * (1 - foreFraction),
    params,
  )
  return { force: add(fore.force, aft.force), moment: fore.moment + aft.moment }
}

export interface RudderForceResult {
  /** Body-frame force at the blade (N): drag brakes the boat, lift steers it. */
  readonly force: Vec2
  /** Yaw moment about the CG, +clockwise (Nm). */
  readonly moment: number
  /** Blade moment at zero command in the same local flow (balanced out by the
   * hull/stock geometry; exposed here to avoid recomputing the foil solution). */
  readonly neutralMoment: number
}

const rudderCoefficients = (alpha: number): { readonly cl: number; readonly cd: number } => {
  const aF = Math.min(Math.abs(alpha), Math.PI - Math.abs(alpha))
  const t = clamp((aF - RUDDER_PROFILE.stallRad) / RUDDER_PROFILE.blendRad, 0, 1)
  return {
    cl: (RUDDER_PROFILE.attachedClScale * (1 - t) + t) * Math.sin(2 * alpha),
    cd: RUDDER_PROFILE.cd0 + (0.5 * (1 - t) + t) * (1 - Math.cos(2 * aF)),
  }
}

/**
 * The rudder as a foil in the local water flow. The flow the blade sees is the
 * hull's velocity plus the yaw rate swinging the stern (v - r*lever), so a
 * turning boat's own rotation feeds back into the blade — the physical origin
 * of yaw damping at speed and of the helm "loading up" mid-turn.
 *
 * The signed angle of attack is (flow-from angle + deflection). Thin-plate
 * cl = sin(2*alpha) is periodic in PI, so sternway (flow from astern) flips the
 * steering sense automatically — backing out of irons steers like a real boat.
 * Post-stall drag along the flow means a hard-over rudder brakes; steering has
 * a cost, and smooth small corrections outrun sawing the helm.
 */
export const rudderForce = (state: BoatState, rudderCmd: number, params: SimParams): RudderForceResult => {
  const delta = clamp(rudderCmd, -1, 1) * params.maxRudderRad
  const uR = state.u
  const vR = state.v - state.r * params.rudderLeverM
  const speed = Math.hypot(uR, vR)
  if (speed < MIN_FLOW_MS) return { force: ZERO, moment: 0, neutralMoment: 0 }
  const beta = Math.atan2(vR, uR) // flow-from angle at the blade, body frame
  const alpha = wrapAngle(beta + delta) // signed AoA off the chord
  const { cl, cd } = rudderCoefficients(alpha)
  const neutral = rudderCoefficients(wrapAngle(beta))
  const q = dynamicPressure(params.rhoWater, params.rudderAreaM2, speed)
  const flowDir = vec(-Math.cos(beta), -Math.sin(beta))
  const liftDir = perp(flowDir)
  // perp(flowDir) is oriented so positive cl (flow from starboard of the chord)
  // pushes the blade to port — starboard helm under way yaws the bow starboard.
  const force = add(scale(liftDir, q * cl), scale(flowDir, q * cd))
  const neutralForceY = liftDir.y * q * neutral.cl + flowDir.y * q * neutral.cd
  return {
    force,
    moment: -params.rudderLeverM * force.y,
    neutralMoment: -params.rudderLeverM * neutralForceY,
  }
}

export interface NetForces {
  /** Body-frame force: x = surge, y = sway (N). */
  readonly force: Vec2
  /** Yaw moment, +clockwise (Nm). */
  readonly moment: number
  /** Sail side force driving heel (N, + = to starboard). */
  readonly sailSideForce: number
  /** Steady sail-lead + heel weather-helm moment (Nm) that the assisted
   * helmsman trims out. Physical rudder input never enters this accumulator. */
  readonly trimTargetMoment: number
  readonly main: SailForceResult
  readonly jib: SailForceResult
}

export const netForces = (
  state: BoatState,
  controls: { rudder: number; mainSheet: number; jibSheet: number },
  apparent: RelativeWind,
  params: SimParams,
): NetForces => {
  const main = sailForce(apparent, controls.mainSheet, params.main, params.rhoAir, state.heel)
  const jib = sailForce(apparent, controls.jibSheet, params.jib, params.rhoAir, state.heel)
  const lateralResistance = lateralResistanceForce(state, params)
  const rudder = rudderForce(state, controls.rudder, params)
  // A balanced spade rudder carries the hull's neutral leeway load without
  // steering the boat. Yaw comes from the command's incremental blade moment;
  // the separated hull stations below own physical rate damping. This avoids
  // teaching the helm-trim accumulator a hidden rudder correction after every
  // key release while retaining the blade's real force and drag in the budget.
  const steeringMoment = rudder.moment - rudder.neutralMoment

  const sailSideForce = main.force.y + jib.force.y

  const dragX = params.hullDragLinear * state.u + params.hullDragQuad * state.u * Math.abs(state.u)
  const dragY = params.swayDragLinear * state.v + params.swayDragQuad * state.v * Math.abs(state.v)

  const force = vec(
    main.force.x + jib.force.x + lateralResistance.force.x + rudder.force.x - dragX,
    main.force.y + jib.force.y + lateralResistance.force.y + rudder.force.y - dragY,
  )

  // Yaw budget: the rudder blade, the sails' lead about the keel (main aft
  // rounds up, jib forward bears away — real helm balance, so trim steers),
  // heel-induced hull asymmetry, and hull yaw damping. The steady part of the
  // sail-lead + weather-helm moment is cancelled by state.helmTrim (see
  // BoatState.helmTrim): only trim/heel CHANGES steer, so a hands-off boat
  // holds its course instead of rounding up forever.
  const passiveYawMoment =
    params.mainCeLeverM * main.force.y * main.attachment +
    params.jibCeLeverM * jib.force.y * jib.attachment -
    params.weatherHelmCoeff * state.heel
  // Neutral-helm hold: a small, smoothly fading course-keeping assist. The
  // rational curve has no inner-20% switch, so tiny corrections and releases
  // never step the yaw damping on or off.
  const helmRatio = Math.abs(controls.rudder) / Math.max(params.helmHoldRudderScale, 1e-6)
  const helmHold = 1 / (1 + helmRatio ** 4)
  // Helm trim models only steady sail/heel balance. Rudder force remains a
  // physical steering input and is never accumulated as hidden control memory.
  const trimTargetMoment = passiveYawMoment
  const moment =
    steeringMoment +
    lateralResistance.moment +
    passiveYawMoment -
    state.helmTrim -
    params.helmHoldYawDamp * helmHold * state.r -
    params.yawDampLinear * state.r -
    params.yawDampQuad * state.r * Math.abs(state.r)

  return { force, moment, sailSideForce, trimTargetMoment, main, jib }
}
