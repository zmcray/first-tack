import { Color, DirectionalLight, HemisphereLight, Object3D, Vector3 } from 'three'
import { RENDER_PARAMS } from '../renderParams'
import type { SkyDomeHandles } from './skyDome'

/**
 * The three-light rig that makes the boat read as a solid object in real light.
 *
 * Every colour here comes off the sky (skyDome's CPU-side samples of the same
 * scattering integral the dome shader runs), so the boat is lit by the sky it is
 * actually standing under. Only the intensities are artistic.
 *
 *   key    — the sun. Warm, low, and the only shadow caster.
 *   fill   — hemisphere: warm sky above, dark sea below, so the shadowed side
 *            of a white hull goes toward sky-blue rather than toward black.
 *   bounce — a weak directional from the anti-sun side and slightly BELOW the
 *            horizon, standing in for light kicking up off the water. This is
 *            the one that stops the underside of the boom and the foot of the
 *            sails going dead, and it is why a real yacht photographs bright
 *            underneath.
 *
 * Shadows: the key light casts, with a tight ortho frustum that FOLLOWS the boat
 * (`setFocus`). The frustum is deliberately small — a few boat lengths — because
 * the only shadow worth having here is the rig's onto its own deck and hull, and
 * a frustum big enough to cover the sea would spend all its texels on water that
 * cannot receive a shadow anyway. The light is also parked only 60 m up the sun
 * ray rather than at infinity: a directional light's direction is
 * position-minus-target, so distance changes nothing visually, but it lets the
 * shadow camera's near/far span 120 m instead of 4 km, which is the difference
 * between clean contact shadows and depth-precision acne.
 */

export interface LightingHandles {
  readonly key: DirectionalLight
  readonly fill: HemisphereLight
  readonly bounce: DirectionalLight
  /** The key light's target; must be in the scene graph for it to aim. */
  readonly keyTarget: Object3D
  /**
   * Re-centre the shadow frustum on a world point (the boat). Cheap: two vector
   * writes and a matrix update, only when the boat has actually moved.
   */
  setFocus(point: Vector3): void
  dispose(): void
}

/** How far up the sun ray the shadow-casting light sits (m). */
const KEY_DISTANCE_M = 60

export const createLighting = (sky: SkyDomeHandles): LightingHandles => {
  const params = RENDER_PARAMS.sky
  const shadows = RENDER_PARAMS.renderer.shadows

  const key = new DirectionalLight(sky.sunlightColor.clone(), params.sunLightIntensity)
  const keyTarget = new Object3D()
  keyTarget.name = 'sunTarget'
  key.target = keyTarget
  key.position.copy(sky.sun).multiplyScalar(KEY_DISTANCE_M)

  key.castShadow = shadows
  if (shadows) {
    const extent = params.shadowExtentM
    key.shadow.mapSize.set(params.shadowMapSize, params.shadowMapSize)
    key.shadow.camera.left = -extent
    key.shadow.camera.right = extent
    key.shadow.camera.top = extent
    key.shadow.camera.bottom = -extent
    key.shadow.camera.near = 1
    key.shadow.camera.far = KEY_DISTANCE_M * 2
    // normalBias, not bias: the rig is full of thin cylinders and single-sided
    // sail panels, where a constant depth bias either peters holes in the
    // contact shadow or leaves acne, depending on the face angle.
    key.shadow.normalBias = params.shadowNormalBias
    key.shadow.bias = params.shadowBias
    key.shadow.camera.updateProjectionMatrix()
  }

  // Hemisphere fill: sky overhead, sea underneath. Both colours are the real
  // radiance of what is actually up there and down there.
  const seaBounce = new Color().copy(sky.awayHazeColor).multiplyScalar(params.seaBounceScale)
  const fill = new HemisphereLight(
    sky.zenithColor.clone().multiplyScalar(params.skyFillScale),
    seaBounce,
    params.hemiIntensity,
  )
  fill.position.set(0, 1, 0)

  // Water bounce: opposite the sun and coming from just under the horizon, so it
  // rakes UP into the boom, the foot of the main, and the underside of the hull
  // flare — the surfaces the key light can never reach.
  const bounce = new DirectionalLight(seaBounce.clone(), params.bounceIntensity)
  // Shares the key's target so both directions stay fixed as the pair follows
  // the boat — a directional light aims from its position to its target, so
  // moving one without the other would silently swing the light around.
  bounce.target = keyTarget
  bounce.position.set(-sky.sun.x * 40, -12, -sky.sun.z * 40)
  bounce.castShadow = false

  const focus = new Vector3(Number.NaN, Number.NaN, Number.NaN)
  const sunOffset = sky.sun.clone().multiplyScalar(KEY_DISTANCE_M)

  return {
    key,
    fill,
    bounce,
    keyTarget,
    setFocus(point) {
      // Snap to a coarse grid rather than tracking continuously: a shadow map
      // that slides by a fraction of a texel every frame shimmers along every
      // edge. Quantizing the frustum origin keeps the texel grid world-locked.
      const q = RENDER_PARAMS.sky.shadowSnapM
      const x = Math.round(point.x / q) * q
      const z = Math.round(point.z / q) * q
      if (x === focus.x && z === focus.z) return
      focus.set(x, 0, z)
      keyTarget.position.set(x, 0, z)
      keyTarget.updateMatrixWorld()
      key.position.set(x + sunOffset.x, sunOffset.y, z + sunOffset.z)
      bounce.position.set(x - sky.sun.x * 40, -12, z - sky.sun.z * 40)
      fill.position.set(x, 1, z)
    },
    dispose() {
      key.dispose()
      fill.dispose()
      bounce.dispose()
    },
  }
}
