import { Mesh, Vector2, Vector3 } from 'three'
import type { PerspectiveCamera, Scene, ShaderMaterial, WebGLRenderer } from 'three'
import { RENDER_PARAMS } from '../renderParams'
import { createOceanGeometry } from './oceanGeometry'
import { createOceanMaterial } from './oceanMaterial'
import { createOceanReflector } from './oceanReflector'
import { createFoamTexture, createRippleNormalTexture } from './oceanTextures'
import { oceanParamsFromWind, oceanWaveTable } from './waveField'
import type { OceanParams } from './waveField'

/**
 * The ocean surface: a camera-centred displaced mesh riding a Gerstner wave
 * field, with a planar reflection pass.
 *
 * This is the whole assembly seam. The pieces are deliberately separable —
 * `waveField.ts` is pure maths with no three import so a physics workstream can
 * float a hull on it, `oceanGeometry.ts` knows only about tessellation,
 * `oceanReflector.ts` only about the mirror pass — and this file is the only
 * place that knows they exist together.
 *
 * Per-frame ordering matters and is easy to get subtly wrong, so it is stated
 * once here:
 *
 *   update(dt, boatPos, chop, env)      advances wave time, rebuilds the table
 *                                       only if the wind actually changed
 *   mesh.onBeforeRender(.., camera)     slides the mesh under THAT camera, then
 *                                       renders the mirror pass
 *
 * The recentre lives in onBeforeRender rather than in update because it must
 * follow the CAMERA, not the boat: the detail budget is spent around the eye,
 * and the eye is not on the boat when the player orbits. Doing it there also
 * means it is correct for any camera the renderer hands us, and it costs
 * nothing — the wave field is evaluated in world space, so sliding the mesh
 * moves the sampling grid without moving a single wave.
 */

/** Wind, as the ocean cares about it. Mirrors the sim's `Environment`. */
export interface OceanEnvironment {
  readonly windSpeedMs: number
  /** Compass radians, 0 = wind FROM north, positive clockwise (sim convention). */
  readonly windFromRad: number
}

export interface OceanHandles {
  /** Caller adds this to the scene. Already lying in the y=0 plane. */
  readonly mesh: Mesh
  /**
   * The surface's ShaderMaterial. Kept reachable (this was the MCR-169 seam on
   * the flat-plane water it replaces) so gust darkening and other conditions
   * cues can write uniforms without recreating the material.
   */
  readonly material: ShaderMaterial
  /** The wave params the surface is currently showing. A hull floating on
   *  `waveField`'s samplers must pass THESE, or it floats on a different sea. */
  readonly params: OceanParams
  /** Simulated seconds the wave field has advanced. Pairs with `params`. */
  readonly time: number
  /**
   * Advance the surface one frame.
   *
   * `boatPos` is accepted for signature continuity with the flat water this
   * replaces (and it is what the render loop has to hand); the mesh follows the
   * camera, not the boat, so it is deliberately unused for placement.
   */
  update(dtSeconds: number, boatPos: Vector3, chop?: number, env?: OceanEnvironment): void
  dispose(): void
}

/** Wind directions this far apart (rad) or closer are treated as unchanged, so
 *  a drifting gust does not rebuild the 20-component table every frame. */
const WIND_EPSILON = 1e-4

/** Wind (m/s) the surface starts on, matching seedSimulator's opening breeze. */
const DEFAULT_WIND_MS = 9

export const createOcean = (sun: Vector3): OceanHandles => {
  const params = RENDER_PARAMS.water

  const grid = createOceanGeometry()
  const rippleMap = createRippleNormalTexture()
  const foamMap = createFoamTexture()
  const reflector = createOceanReflector(params.textureSize)

  const { material, uploadWaveTable } = createOceanMaterial({
    sunDirection: sun.clone().normalize(),
    reflectionTexture: reflector.texture,
    reflectionMatrix: reflector.textureMatrix,
    rippleMap,
    foamMap,
    cellSlope: grid.cellSlope,
    cellFloor: grid.cellFloor,
  })

  const mesh = new Mesh(grid.geometry, material)
  mesh.name = 'ocean'
  // The disc is authored in the XZ plane already, so no rotation: the wave
  // field's directions are world XZ and a rotated mesh would silently
  // reinterpret them.
  mesh.position.set(0, 0, 0)
  // Its bounding sphere is a fixed generous one (see oceanGeometry) and it is
  // the one thing in the scene that is always on screen; culling it can only
  // ever be a bug, never a saving.
  mesh.frustumCulled = false

  // Opening conditions, replaced by the sim's own wind on the first update().
  // Non-zero so a still frame rendered before any update (a capture, a test)
  // still shows a sea rather than a mirror.
  let waveParams = oceanParamsFromWind(DEFAULT_WIND_MS, 0, 0, {
    amplitudeScale: params.amplitudeScale,
    peakWavelengthScale: params.peakWavelengthScale,
    steepness: params.steepness,
    swellOffsetRad: params.swellOffsetRad,
    swellBoost: params.swellBoost,
  })
  let time = 0
  uploadWaveTable(oceanWaveTable(waveParams))

  /**
   * Downwind unit vector in world XZ; the ripple octaves and the foam drift
   * along it. Decoded from the wave heading with the SAME -Z-is-north
   * convention `waveField` uses, so the detail drifts the way the geometry
   * travels rather than at some angle to it.
   */
  const syncWindDir = (): void => {
    ;(material.uniforms.uWindDir.value as Vector2).set(
      Math.sin(waveParams.waveHeadingRad),
      0 - Math.cos(waveParams.waveHeadingRad),
    )
  }
  syncWindDir()

  const update: OceanHandles['update'] = (dtSeconds, _boatPos, chop = 0, env) => {
    time += dtSeconds
    material.uniforms.uWaveTime.value = time
    material.uniforms.uTime.value = time

    const windSpeed = env?.windSpeedMs ?? waveParams.windSpeedMs
    const heading = env ? env.windFromRad + Math.PI : waveParams.waveHeadingRad
    const changed =
      windSpeed !== waveParams.windSpeedMs ||
      Math.abs(heading - waveParams.waveHeadingRad) > WIND_EPSILON ||
      chop !== waveParams.chop

    if (changed) {
      waveParams = {
        ...waveParams,
        windSpeedMs: windSpeed,
        waveHeadingRad: heading,
        chop,
      }
      uploadWaveTable(oceanWaveTable(waveParams))
      syncWindDir()
    }
  }

  mesh.onBeforeRender = (
    renderer: WebGLRenderer,
    scene: Scene,
    camera: PerspectiveCamera,
  ): void => {
    // Slide the disc under the eye. Continuous, not snapped: the waves live in
    // world space, so there is no pattern to lock to a grid and a snap would
    // only make the LOD rings jump.
    mesh.position.set(camera.position.x, 0, camera.position.z)
    mesh.updateMatrixWorld()
    reflector.update(renderer, scene, camera, mesh)
  }

  return {
    mesh,
    material,
    get params() {
      return waveParams
    },
    get time() {
      return time
    },
    update,
    dispose() {
      grid.geometry.dispose()
      rippleMap.dispose()
      foamMap.dispose()
      reflector.dispose()
      material.dispose()
    },
  }
}

export {
  oceanDisplacement,
  oceanJacobian,
  oceanNormal,
  oceanParamsFromWind,
  oceanRestCoordinates,
  oceanSurfaceHeight,
  oceanWaveTable,
  buildOceanWaveTable,
  DEFAULT_OCEAN_PARAMS,
  OCEAN_WAVE_COUNT,
} from './waveField'
export type { OceanParams, OceanWaveTable } from './waveField'
