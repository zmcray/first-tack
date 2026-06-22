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
  rudderMomentCoeff: 80,
  maxRudderRad: toRad(35),
  // Mild, realistic weather helm: a heeled boat wants to round up, but gently
  // enough that a beginner holds a reach with a light touch (and the hero screen
  // tracks a believable reach for a minute hands-off) rather than rounding into
  // irons. The rudder, not weather helm, carries a tack through head-to-wind, so
  // softening this leaves tacking intact (verified across 40..150 in tuning).
  weatherHelmCoeff: 50,
  yawDampLinear: 1200,
  yawDampQuad: 2000,
  heelMaxRad: toRad(35),
  heelTauS: 1.5,
  // Full heel up to a beam reach; faded to zero by a deep broad reach, so
  // running with the sails in stays nearly upright (point of sail, not trim).
  heelFalloffStartRad: toRad(90),
  heelFalloffEndRad: toRad(140),
}
