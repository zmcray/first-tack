import {
  DataTexture,
  PlaneGeometry,
  RepeatWrapping,
  RGBAFormat,
  UnsignedByteType,
} from 'three'
import type { Vector3 } from 'three'
import type { ShaderMaterial } from 'three'
import { Water } from 'three/addons/objects/Water.js'
import { RENDER_PARAMS } from './renderParams'

/**
 * Reflective water plane (three/addons Water). The plane is huge
 * (RENDER_PARAMS.water.sizeM) and recentered on the boat each frame so it reads
 * as an infinite sea ... the camera can never sail to an edge. Ripples animate
 * by advancing the shader `time` uniform.
 *
 * World frame: water lies on the y=0 plane; the geometry is authored in the XY
 * plane and rotated -pi/2 about X so +Z (geometry up) becomes +Y (world up).
 *
 * The Water shader's `material.uniforms` (time, sunDirection, waterColor, ...)
 * is exposed on the returned handle as the MCR-169 seam: cat's-paw gust
 * darkening will patch this material later via onBeforeCompile / uniform writes,
 * so it must remain reachable from outside this module.
 */

export interface WaterHandles {
  /** Caller adds to the scene; already rotated flat onto y=0. */
  water: Water
  /**
   * MCR-169 SEAM: the Water mesh's ShaderMaterial. Has `.uniforms` (time,
   * sunDirection, waterColor, distortionScale, ...). Patch cat's-paw gust
   * darkening here via onBeforeCompile or direct uniform writes ... do not
   * recreate the material, mutate this one.
   */
  material: ShaderMaterial
  /** Advance ripples by dt and recenter the plane on the boat. */
  update(dtSeconds: number, boatPos: Vector3, chop?: number): void
}

/**
 * World-space period (m) the recenter snaps to. The Water shader samples the
 * normal map at `worldPosition.xz` (size uniform = 1), so the ripple field is
 * anchored in world space. Snapping the plane's origin to a multiple of this
 * period keeps the visible pattern locked to the world instead of sliding with
 * the boat, while still following it closely enough to never expose an edge.
 * 200 m is a few hundred meters as specified, well inside the 10 km plane.
 */
const RECENTER_PERIOD_M = 200

/** Procedural normal-map resolution. 256^2 is plenty for a gentle ripple field. */
const NORMAL_MAP_SIZE = 256

const clamp01 = (value: number): number => Math.min(1, Math.max(0, value))

/**
 * Build a tileable RGBA normal map of gentle water ripples. Stock
 * three/examples/textures/waternormals.jpg is NOT shipped in this install (it
 * lives in the three GitHub repo, not the npm package), so we synthesize one:
 * a sum of a few sine waves whose integer periods divide the texture width,
 * guaranteeing seamless wrap. Normals point mostly +Z (encoded ~ (128,128,255))
 * with low-amplitude perturbation so the sea stays calm, not choppy.
 */
const makeWaterNormals = (): DataTexture => {
  const size = NORMAL_MAP_SIZE
  const data = new Uint8Array(size * size * 4)
  const twoPi = Math.PI * 2

  // Integer wave counts across the texture -> exact tiling at the seam.
  const waves = [
    { kx: 1, ky: 2, amp: 0.16, phase: 0.0 },
    { kx: 3, ky: 1, amp: 0.1, phase: 1.7 },
    { kx: 2, ky: 4, amp: 0.06, phase: 3.1 },
  ]

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = x / size
      const v = y / size

      // Height field h(u,v); the surface normal is (-dh/du, -dh/dv, 1) normalized.
      let dhdu = 0
      let dhdv = 0
      for (const w of waves) {
        const phaseU = twoPi * w.kx * u + w.phase
        const phaseV = twoPi * w.ky * v + w.phase
        dhdu += w.amp * w.kx * Math.cos(phaseU) * Math.sin(phaseV)
        dhdv += w.amp * w.ky * Math.sin(phaseU) * Math.cos(phaseV)
      }

      let nx = -dhdu
      let ny = -dhdv
      const nz = 1
      const inv = 1 / Math.sqrt(nx * nx + ny * ny + nz * nz)
      nx *= inv
      ny *= inv
      const nzn = nz * inv

      const i = (y * size + x) * 4
      // Encode [-1,1] -> [0,255]; mostly-up normals land near (128,128,255).
      data[i] = Math.round((nx * 0.5 + 0.5) * 255)
      data[i + 1] = Math.round((ny * 0.5 + 0.5) * 255)
      data[i + 2] = Math.round((nzn * 0.5 + 0.5) * 255)
      data[i + 3] = 255
    }
  }

  const texture = new DataTexture(data, size, size, RGBAFormat, UnsignedByteType)
  texture.wrapS = RepeatWrapping
  texture.wrapT = RepeatWrapping
  texture.needsUpdate = true
  return texture
}

export const createWater = (sun: Vector3): WaterHandles => {
  const params = RENDER_PARAMS.water

  const waterNormals = makeWaterNormals()

  const water = new Water(new PlaneGeometry(params.sizeM, params.sizeM), {
    textureWidth: params.textureSize,
    textureHeight: params.textureSize,
    waterNormals,
    sunDirection: sun.clone().normalize(),
    sunColor: params.sunColor,
    waterColor: params.waterColor,
    distortionScale: params.distortionScale,
    fog: true,
  })

  // Lay the plane flat: geometry up (+Z) becomes world up (+Y).
  water.rotation.x = -Math.PI / 2

  const material = water.material

  const update = (dtSeconds: number, boatPos: Vector3, chop = 0): void => {
    // Scroll the ripple field. flowSpeed is texture-space units/sec equivalent.
    material.uniforms['time'].value += dtSeconds * params.flowSpeed
    material.uniforms['distortionScale'].value = params.distortionScale * (1 + clamp01(chop) * 1.35)

    // Quantized recenter: snap the plane origin to a world-space grid so the
    // ripple pattern stays anchored to the world rather than locking to the
    // boat. y stays on the water plane.
    water.position.x = Math.round(boatPos.x / RECENTER_PERIOD_M) * RECENTER_PERIOD_M
    water.position.z = Math.round(boatPos.z / RECENTER_PERIOD_M) * RECENTER_PERIOD_M
    water.position.y = 0
  }

  return { water, material, update }
}
