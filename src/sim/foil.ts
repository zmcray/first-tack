import { clamp, toRad } from './vec'

export interface FoilCoeffs {
  readonly cl: number
  readonly cd: number
}

/**
 * Flat-plate closed forms (PRD): Cl = sin(2a), Cd = 1 - cos(2a).
 * alpha is the unsigned angle of attack, clamped to [0, PI/2].
 * Lift peaks at 45 degrees; drag grows monotonically to 2 at 90 degrees.
 */
export const flatPlate = (alpha: number): FoilCoeffs => {
  const a = clamp(Math.abs(alpha), 0, Math.PI / 2)
  return { cl: Math.sin(2 * a), cd: 1 - Math.cos(2 * a) }
}

export interface FoilProfile {
  /** Angle of attack where attached flow lets go. */
  readonly stallRad: number
  /** Width of the stall-to-flat-plate blend region. */
  readonly blendRad: number
  /** Lift multiplier while flow stays attached (camber / aspect-ratio bonus). */
  readonly attachedClScale: number
  /** Parasite drag floor while attached. */
  readonly cd0: number
}

/**
 * Soft cambered sail: attached flow to ~30deg with L/D around 5, then a
 * blend into the post-stall flat plate. Pure flat plates give L/D = 1 at
 * best, which makes a dead run outrun a beam reach ... contradicting both
 * real sailing and the curriculum. Attached flow is where the teaching
 * truths live.
 */
export const SAIL_PROFILE: FoilProfile = {
  stallRad: toRad(30),
  blendRad: toRad(15),
  attachedClScale: 1.5,
  cd0: 0.05,
}

/** Symmetric keel/hull foil: stiffer lift slope, earlier stall, cleaner drag. */
export const KEEL_PROFILE: FoilProfile = {
  stallRad: toRad(15),
  blendRad: toRad(10),
  attachedClScale: 2.0,
  cd0: 0.01,
}

/** Balanced spade rudder: attached to ~20deg (deeper than the keel — it works
 *  in accelerated flow and at higher aspect), then stalls to the flat plate.
 *  Hard-over (35deg) is deliberately past stall: yanking the helm mushes and
 *  brakes instead of turning harder, which is the real cost of rough steering. */
export const RUDDER_PROFILE: FoilProfile = {
  stallRad: toRad(22),
  blendRad: toRad(13),
  attachedClScale: 2.2,
  cd0: 0.015,
}

/**
 * Lift/drag for a real(ish) foil: attached-flow region below stall, then a
 * continuous blend to the flat-plate solution. At 90 degrees this is exactly
 * the flat plate (cl 0, cd 2), so running before the wind still works.
 */
export const liftingFoil = (alpha: number, profile: FoilProfile): FoilCoeffs => {
  const a = clamp(Math.abs(alpha), 0, Math.PI / 2)
  const fp = flatPlate(a)
  const t = clamp((a - profile.stallRad) / profile.blendRad, 0, 1)
  const attachedCl = profile.attachedClScale * Math.sin(2 * a)
  const attachedCd = profile.cd0 + 0.5 * (1 - Math.cos(2 * a))
  return {
    cl: attachedCl * (1 - t) + fp.cl * t,
    cd: attachedCd * (1 - t) + fp.cd * t,
  }
}

/** Dynamic pressure times reference area: q = 0.5 * rho * A * V^2. */
export const dynamicPressure = (rho: number, areaM2: number, speedMs: number): number =>
  0.5 * rho * areaM2 * speedMs * speedMs
