import { FogExp2, Vector3 } from 'three'
import type { Color, DirectionalLight, HemisphereLight, Mesh, Object3D } from 'three'
import { RENDER_PARAMS } from './renderParams'
import { applyAerialPerspective } from './atmosphere/aerialPerspective'
import { createLighting } from './atmosphere/lighting'
import { createSkyDome } from './atmosphere/skyDome'

/**
 * Atmosphere assembly. The physics lives in `atmosphere/`; this module is the
 * seam the scene builds against, and it exists to enforce one rule:
 *
 *   the sun's position is computed ONCE, and everything that cares about it —
 *   the sky dome, the key light, the haze, the sea's glint — is handed the same
 *   vector.
 *
 * That rule is the reason this file has survived three rewrites of what is
 * behind it. The project's named bug class is a frame convention recomputed in
 * three places and drifting; a scene whose sun is at 138deg for the sky and
 * 142deg for the water has exactly that bug, and it looks like a rendering
 * problem rather than an arithmetic one.
 *
 * Ordering note: `applyAerialPerspective` patches three's fog shader chunks
 * globally and must therefore run before any material in the scene compiles.
 * `createSky` calls it, so building the sky first (as scene.ts does) is not a
 * stylistic choice.
 */

export interface SkyHandles {
  /** The sky dome mesh. Caller adds it to the scene. */
  sky: Mesh
  /** Normalized sun direction; feeds the water sunDirection + the key light. */
  sun: Vector3
  /** Warm key light along the sun ray. The only shadow caster in the scene. */
  sunLight: DirectionalLight
  /** Sky/sea hemisphere fill so shadowed faces never go black. */
  hemiLight: HemisphereLight
  /** Weak up-raking water bounce, opposite the sun. */
  bounceLight: DirectionalLight
  /** The key light's aim point; must be added to the scene for it to aim. */
  sunTarget: Object3D
  /** Horizon radiance toward the sun (HDR linear) — the warm side of the haze. */
  hazeSunward: Color
  /** Horizon radiance away from the sun (HDR linear) — the cool side. */
  hazeLeeward: Color
  /**
   * Advance wind-driven cloud drift. Called from the render loop's update pass
   * (never from the draw), so a deterministic capture that steps the world
   * without drawing still gets the sky it would have had.
   */
  update(dt: number): void
  /** Re-centre the shadow frustum on the boat. */
  setFocus(point: Vector3): void
  dispose(): void
}

export const createSky = (): SkyHandles => {
  // Patch the fog chunks BEFORE anything compiles a material (see the note
  // above). Returns the same two horizon colours the dome derives, so the seam
  // between hazed geometry and the sky it fades into is exact rather than close.
  const haze = applyAerialPerspective()

  const dome = createSkyDome()
  const lights = createLighting(dome)

  return {
    sky: dome.mesh,
    sun: dome.sun,
    sunLight: lights.key,
    hemiLight: lights.fill,
    bounceLight: lights.bounce,
    sunTarget: lights.keyTarget,
    hazeSunward: haze.towardSun,
    hazeLeeward: haze.awayFromSun,
    update: (dt) => dome.update(dt),
    setFocus: (point) => lights.setFocus(point),
    dispose() {
      lights.dispose()
      dome.dispose()
    },
  }
}

/**
 * Exponential-squared distance haze so the sea plane's edge dissolves into the
 * sky instead of showing a hard seam.
 *
 * Only the DENSITY is meaningful. The colour on this object is a fallback three
 * needs to populate its fog uniform; the patched shader chunk computes the haze
 * colour per fragment from the view direction instead
 * (atmosphere/aerialPerspective.ts), because air over water is not one colour —
 * it is hot gold into the sun and cool grey away from it, and averaging those
 * two into a single fog tint is what makes a CG seascape look like one.
 */
export const createFog = (): FogExp2 =>
  new FogExp2(RENDER_PARAMS.fog.color, RENDER_PARAMS.fog.density)
