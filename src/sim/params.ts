import type { SimParams } from './types'
import { toRad } from './vec'

/**
 * Default keelboat, J/24-scale. Values are honest orders of magnitude, not
 * measured data; the test suite asserts relationships (no-go emerges, beam
 * reach fastest, over-sheeting slows), which hold across a wide band of
 * plausible parameters. Tuning "feel" happens against the 3D build (MCR-168+).
 */
export const DEFAULT_PARAMS: SimParams = {
  massKg: 1400,
  yawInertia: 2500,
  rhoAir: 1.225,
  rhoWater: 1025,
  main: { areaM2: 14, boomMinRad: toRad(6), boomMaxRad: toRad(85) },
  jib: { areaM2: 10, boomMinRad: toRad(8), boomMaxRad: toRad(70) },
  keelAreaM2: 1.6,
  ceHeightM: 4.0,
  gmMeters: 1.2,
  hullDragLinear: 30,
  hullDragQuad: 45,
  swayDragLinear: 300,
  swayDragQuad: 800,
  // Physical rudder (foil in the local flow). Area trimmed below the real
  // ~0.5 m^2 because the model has no added yaw inertia; with the damping
  // below it turns ~90deg in 3-4 s at hull speed, like the real boat.
  rudderAreaM2: 0.28,
  rudderLeverM: 3.0,
  maxRudderRad: toRad(35),
  // Sail lead: main CE aft of the keel rounds up, jib forward bears away.
  // Chosen so balanced close-hauled trim carries slight weather helm (main
  // Fy ~1.4x jib Fy at these areas) and easing the main visibly bears off.
  mainCeLeverM: -0.6,
  jibCeLeverM: 0.7,
  // Mild heel-induced weather helm on top of sail lead: a heeled boat wants to
  // round up, but gently enough that a beginner holds a reach with a light
  // touch rather than rounding into irons.
  weatherHelmCoeff: 50,
  // How fast the helm "trims out" a steady sail-lead / weather-helm moment
  // (BoatState.helmTrim). Long enough that a sheet change or building heel
  // visibly swings the bow first; short enough that a hands-off boat settles
  // onto a straight line within a few seconds.
  helmTrimTauS: 3,
  // Strong enough that the residual sail-lead feedback (heading drift ->
  // passive moment change -> helmTrim lag) cannot sustain a slow turn; only
  // active near-centered rudder, so steering feel is untouched.
  helmHoldYawDamp: 8000,
  // Hull yaw damping sets the turn tempo (the rudder blade's own flow feedback
  // scales with blade area, so area barely changes steady turn rate). Raised
  // from 800/2500 after play-testing read the boat as twitchy: full helm now
  // takes ~3.3 s through 90 deg at speed and a committed tack ~6 s — keelboat
  // stately, still through the eye of the wind, and (the binding constraint)
  // fast enough that the tack drill's stall detector doesn't trip on a clean
  // keyboard tack. 3200/16000 read even better but stalled the drill.
  yawDampLinear: 2600,
  yawDampQuad: 12000,
  heelMaxRad: toRad(35),
  heelTauS: 1.5,
  // Full heel up to a beam reach; faded to zero by a deep broad reach, so
  // running with the sails in stays nearly upright (point of sail, not trim).
  heelFalloffStartRad: toRad(90),
  heelFalloffEndRad: toRad(140),
}
