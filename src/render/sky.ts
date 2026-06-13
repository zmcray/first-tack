import {
  Color,
  DirectionalLight,
  FogExp2,
  HemisphereLight,
  MathUtils,
  Vector3,
} from 'three'
import { Sky } from 'three/addons/objects/Sky.js'
import { RENDER_PARAMS } from './renderParams'

/**
 * Atmosphere layer: the analytic Preetham sky, the sun direction derived from
 * it, and the two lights that key/fill the scene off that same direction. Sun
 * geometry is computed ONCE here so the sky, the directional key light, and the
 * water glint all agree on where the sun is ... the project's named bug class is
 * a frame-convention drift between three independent recomputations, so this is
 * the single source for `sun`.
 *
 * World frame (matches frameAdapter.ts / cameraRig.ts): right-handed, Y up. The
 * sun is placed low (elevation 9 deg) for long golden-hour light. Shadows are
 * intentionally OFF ... the Water.js custom shader cannot receive standard
 * shadow maps (RENDER_PARAMS.renderer.shadows = false, eng review 6A), so we
 * never enable shadow casting and keep the lights cheap.
 */

export interface SkyHandles {
  /** Caller adds to the scene; already scaled large enough to enclose it. */
  sky: Sky
  /** Normalized sun direction; feeds the water sunDirection + the key light. */
  sun: Vector3
  /** Warm key light placed far along `sun`. */
  sunLight: DirectionalLight
  /** Soft sky/sea fill so shadowed faces never go black. */
  hemiLight: HemisphereLight
}

/** Box geometry is unit-sized; this puts the sky dome well outside the scene. */
const SKY_SCALE = 10000
/** Push the directional light effectively to infinity along the sun ray. */
const SUN_LIGHT_DISTANCE = 4000

export const createSky = (): SkyHandles => {
  const params = RENDER_PARAMS.sky

  const sky = new Sky()
  sky.scale.setScalar(SKY_SCALE)

  const uniforms = sky.material.uniforms
  uniforms['turbidity'].value = params.turbidity
  uniforms['rayleigh'].value = params.rayleigh
  uniforms['mieCoefficient'].value = params.mieCoefficient
  uniforms['mieDirectionalG'].value = params.mieDirectionalG

  // Canonical three sun placement: spherical coords from elevation + azimuth.
  // phi is the polar angle from +Y (so 90 - elevation), theta the azimuth.
  const phi = MathUtils.degToRad(90 - params.sunElevationDeg)
  const theta = MathUtils.degToRad(params.sunAzimuthDeg)
  const sun = new Vector3().setFromSphericalCoords(1, phi, theta)
  uniforms['sunPosition'].value.copy(sun)

  // Warm, low-elevation key light along the sun ray. Intensity tuned in
  // renderParams alongside exposure and the sky so the golden-hour look is one
  // coherent set of dials.
  const sunLight = new DirectionalLight(new Color(RENDER_PARAMS.water.sunColor), params.sunLightIntensity)
  sunLight.position.copy(sun).multiplyScalar(SUN_LIGHT_DISTANCE)
  sunLight.castShadow = false

  // Soft fill: warm sky overhead, muted graphite-teal sea bounce from below.
  const hemiLight = new HemisphereLight(
    new Color(RENDER_PARAMS.fog.color),
    new Color(RENDER_PARAMS.water.waterColor),
    params.hemiIntensity,
  )
  hemiLight.position.set(0, 50, 0)

  return { sky, sun, sunLight, hemiLight }
}

/**
 * Hazy sailcloth horizon. Exponential-squared fog so the 10 km water plane edge
 * dissolves into the sky instead of showing a hard seam. scene.ts assigns this
 * to `scene.fog`. Lives here because the fog color is part of the same
 * golden-hour atmosphere as the sky.
 */
export const createFog = (): FogExp2 =>
  new FogExp2(RENDER_PARAMS.fog.color, RENDER_PARAMS.fog.density)
