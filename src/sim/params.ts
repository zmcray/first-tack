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
  yawInertia: 3800,
  rhoAir: 1.225,
  rhoWater: 1025,
  main: { areaM2: 14, boomMinRad: toRad(6), boomMaxRad: toRad(85) },
  jib: { areaM2: 10, boomMinRad: toRad(8), boomMaxRad: toRad(70) },
  keelAreaM2: 1.6,
  // Split lateral resistance fore/aft so yaw creates opposite local leeway at
  // the two stations. Their forces naturally oppose rotation and grow with
  // water speed; at r=0 the split sums to the original keel force exactly.
  lateralResistanceForeLeverM: 0.9,
  lateralResistanceAftLeverM: -0.9,
  lateralResistanceForeFraction: 0.5,
  ceHeightM: 4.0,
  gmMeters: 1.2,
  hullDragLinear: 30,
  hullDragQuad: 45,
  swayDragLinear: 300,
  swayDragQuad: 800,
  // Physical rudder (foil in local flow), paired with a more credible yaw
  // inertia and the speed-dependent fore/aft lateral-resistance stations.
  rudderAreaM2: 0.4,
  rudderLeverM: 3.0,
  // 32 deg rather than a helm's-limit 35: full arrow-key helm was swinging the
  // bow faster than a new sailor could read the wind, so the turn is eased back
  // slightly. Do NOT keep cutting this — the tack-through-gate drill's scripted
  // 3s hard-over tack still passes at 31 deg and stalls head-to-wind at 30, so
  // 32 is a deliberate step back from that cliff, not a free knob.
  maxRudderRad: toRad(32),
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
  // Small residual course-hold assist; most yaw damping now emerges from the
  // separated lateral-resistance stations and the physical rudder.
  helmHoldYawDamp: 1600,
  helmHoldRudderScale: 0.2,
  // Residual viscous/form damping. Kept below the old magic coefficients now
  // that the fore/aft stations supply speed-dependent physical yaw damping.
  yawDampLinear: 1800,
  yawDampQuad: 9000,
  heelMaxRad: toRad(35),
  heelTauS: 1.5,
  // Full heel up to a beam reach; faded to zero by a deep broad reach, so
  // running with the sails in stays nearly upright (point of sail, not trim).
  heelFalloffStartRad: toRad(90),
  heelFalloffEndRad: toRad(140),
}
