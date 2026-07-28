import { ClampToEdgeWrapping, type DataTexture } from 'three'
import { buildTexture, fbm, hash2, heightToNormal } from './procTexture'

/**
 * Hull gelcoat surface detail: a shallow "orange peel" unfairness normal map
 * (what stops a hull reading as a mathematically perfect surface under
 * specular light) and a non-tiling waterline roughness ramp (wet cloth-like
 * near-mirror at the waterline, dry matte gelcoat above it).
 */

const clamp01 = (x: number): number => (x < 0 ? 0 : x > 1 ? 1 : x)
const smoothstep = (edge0: number, edge1: number, x: number): number => {
  const t = clamp01((x - edge0) / (edge1 - edge0))
  return t * t * (3 - 2 * t)
}

// -------------------------- orange peel normal -----------------------------

const PEEL_BIG_PERIOD = 6 // gentle hand-laid waviness, few cycles per texture
const PEEL_BIG_OCTAVES = 3
const PEEL_BIG_AMP = 1.0

const PEEL_FINE_PERIOD = 34 // finer surface texture within the waviness
const PEEL_FINE_OCTAVES = 2
const PEEL_FINE_AMP = 0.35

// Deliberately low: this is a "not perfectly flat" cue, not visible bumps.
const PEEL_NORMAL_STRENGTH = 0.9

export const buildGelcoatNormal = (opts?: { width?: number; height?: number }): DataTexture => {
  const width = opts?.width ?? 512
  const height = opts?.height ?? 512

  return buildTexture({ width, height, colorSpace: 'linear' }, (data, w, h) => {
    const heightField = new Float32Array(w * h)
    for (let y = 0; y < h; y++) {
      const v = (y + 0.5) / h
      const rowOffset = y * w
      for (let x = 0; x < w; x++) {
        const u = (x + 0.5) / w
        const big = fbm(u * PEEL_BIG_PERIOD, v * PEEL_BIG_PERIOD, PEEL_BIG_PERIOD, PEEL_BIG_PERIOD, PEEL_BIG_OCTAVES, 29)
        const fine = fbm(
          u * PEEL_FINE_PERIOD,
          v * PEEL_FINE_PERIOD,
          PEEL_FINE_PERIOD,
          PEEL_FINE_PERIOD,
          PEEL_FINE_OCTAVES,
          971,
        )
        heightField[rowOffset + x] = (big - 0.5) * 2 * PEEL_BIG_AMP + (fine - 0.5) * 2 * PEEL_FINE_AMP
      }
    }
    heightToNormal(heightField, w, h, PEEL_NORMAL_STRENGTH, data)
    for (let i = 3; i < data.length; i += 4) data[i] = 255
  })
}

// ------------------------ waterline roughness ramp --------------------------

const WET_ROUGHNESS = 0.04
const DRY_ROUGHNESS = 0.32
const RAMP_V = 0.35 // v at which the band reaches dry roughness, before jitter

const EDGE_PERIOD_U = 10 // ragged-edge perturbation frequency around the hull
const EDGE_OCTAVES = 2
const EDGE_AMOUNT = 0.05 // +- jitter on rampV, in v-units

const DRIP_COUNT = 6
const DRIP_WIDTH_U = 0.02 // narrow streak in u
const DRIP_DEPTH_V = 0.12 // how far a drip extends the wet band downward... i.e. upward in v

export const buildWaterlineRoughness = (opts?: { width?: number; height?: number }): DataTexture => {
  const width = opts?.width ?? 512
  const height = opts?.height ?? 512

  // Precompute deterministic drip streak centers once (not per texel).
  const dripU = new Float64Array(DRIP_COUNT)
  const dripStrength = new Float64Array(DRIP_COUNT)
  for (let i = 0; i < DRIP_COUNT; i++) {
    dripU[i] = hash2(i, 7, 4242)
    dripStrength[i] = 0.5 + 0.5 * hash2(i, 13, 4242)
  }

  return buildTexture(
    {
      width,
      height,
      colorSpace: 'linear',
      // The band is anchored at the waterline (v=0) and never repeats up the
      // topsides, so wrapT would smear the dry-hull color back down at v=1.
      wrapT: ClampToEdgeWrapping,
    },
    (data, w, h) => {
      for (let y = 0; y < h; y++) {
        const v = (y + 0.5) / h
        const rowOffset = y * w
        for (let x = 0; x < w; x++) {
          const u = (x + 0.5) / w

          const edgeNoise = fbm(u * EDGE_PERIOD_U, 0.5, EDGE_PERIOD_U, 1, EDGE_OCTAVES, 61)
          let rampV = RAMP_V + (edgeNoise - 0.5) * 2 * EDGE_AMOUNT

          for (let i = 0; i < DRIP_COUNT; i++) {
            const du = u - dripU[i]
            const falloff = Math.exp(-(du * du) / (DRIP_WIDTH_U * DRIP_WIDTH_U))
            rampV += dripStrength[i] * DRIP_DEPTH_V * falloff
          }

          const t = smoothstep(0, Math.max(rampV, 0.001), v)
          const roughness = WET_ROUGHNESS + (DRY_ROUGHNESS - WET_ROUGHNESS) * t

          const i4 = (rowOffset + x) * 4
          const byte = Math.round(clamp01(roughness) * 255)
          // MeshPhysicalMaterial reads roughnessMap.g; mirror into r/b so any
          // consumer sampling a "wrong" channel still gets a sane value.
          data[i4] = byte
          data[i4 + 1] = byte
          data[i4 + 2] = byte
          data[i4 + 3] = 255
        }
      }
    },
  )
}
