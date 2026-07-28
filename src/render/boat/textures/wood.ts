import type { DataTexture } from 'three'
import { buildTexture, fbm, hash2, heightToNormal } from './procTexture'

/**
 * Procedural wood finishes: varnished mahogany trim, a holystoned teak deck,
 * and a bare varnished spruce spar. All three are tileable in both axes
 * (RepeatWrapping, the buildTexture default) since they wrap around or repeat
 * along real hull/deck/spar surfaces rather than being baked once like the
 * sail. Grain is built the same way in each: fbm sampled at a LOW frequency
 * along the grain direction (so features are long and slow-varying, i.e.
 * "stretched") and a HIGHER frequency across it (so many thin parallel
 * streaks sit side by side) -- that asymmetry is what makes value noise read
 * as wood grain instead of a blob.
 *
 * Perf: each wood type's albedo and normal share the same fbm-driven grain
 * sample. Like sailcloth, that sample is computed once per pixel and reused
 * for both maps (albedo bytes written directly, height stashed for the
 * normal pass) instead of re-running the (relatively expensive) fbm twice.
 */

interface WoodMaps {
  albedo: DataTexture
  normal: DataTexture
}

const clamp01 = (x: number): number => (x < 0 ? 0 : x > 1 ? 1 : x)
const smoothstep = (edge0: number, edge1: number, x: number): number => {
  const t = clamp01((x - edge0) / (edge1 - edge0))
  return t * t * (3 - 2 * t)
}
const mod = (a: number, n: number): number => a - Math.floor(a / n) * n

// ============================== mahogany ==================================

const MAHOGANY_BASE_R = 0.56
const MAHOGANY_BASE_G = 0.255
const MAHOGANY_BASE_B = 0.145

const MAHOGANY_GRAIN_PERIOD_U = 3 // long streaks along U (fore-and-aft grain)
const MAHOGANY_GRAIN_PERIOD_V = 26 // fine variation across the plank
const MAHOGANY_GRAIN_OCTAVES = 3 // 4th octave's extra fine-grain was inaudible against the perf cost
const MAHOGANY_GRAIN_AMP = 0.16
const MAHOGANY_GRAIN_HEIGHT_AMP = 0.9

const MAHOGANY_RIBBON_PERIOD_U = 2
const MAHOGANY_RIBBON_PERIOD_V = 7
const MAHOGANY_RIBBON_THRESHOLD = 0.62
const MAHOGANY_RIBBON_DARK = 0.22

const MAHOGANY_SEAM_HALF_FRAC = 0.018 // fraction of one plank's V-width
const MAHOGANY_SEAM_DARK = 0.35
const MAHOGANY_SEAM_GROOVE = 1.4

const MAHOGANY_NORMAL_STRENGTH = 2.2

export const buildVarnishedMahogany = (opts?: { width?: number; height?: number; plankCount?: number }): WoodMaps => {
  const width = opts?.width ?? 1024
  const height = opts?.height ?? 1024
  const plankCount = Math.max(1, opts?.plankCount ?? 8)

  let heightField: Float32Array | null = null

  const albedo = buildTexture({ width, height, colorSpace: 'srgb' }, (data, w, h) => {
    const hField = new Float32Array(w * h)
    for (let y = 0; y < h; y++) {
      const v = (y + 0.5) / h
      const seg = v * plankCount
      const frac = seg - Math.floor(seg)
      const distToSeam = Math.min(frac, 1 - frac)
      const seamT = 1 - smoothstep(0, MAHOGANY_SEAM_HALF_FRAC, distToSeam)
      const rowOffset = y * w

      for (let x = 0; x < w; x++) {
        const u = (x + 0.5) / w

        const grain = fbm(
          u * MAHOGANY_GRAIN_PERIOD_U,
          v * MAHOGANY_GRAIN_PERIOD_V,
          MAHOGANY_GRAIN_PERIOD_U,
          MAHOGANY_GRAIN_PERIOD_V,
          MAHOGANY_GRAIN_OCTAVES,
          17,
        )
        const grainSigned = (grain - 0.5) * 2

        const ribbon = fbm(
          u * MAHOGANY_RIBBON_PERIOD_U,
          v * MAHOGANY_RIBBON_PERIOD_V,
          MAHOGANY_RIBBON_PERIOD_U,
          MAHOGANY_RIBBON_PERIOD_V,
          2,
          401,
        )
        const ribbonDark =
          ribbon > MAHOGANY_RIBBON_THRESHOLD
            ? ((ribbon - MAHOGANY_RIBBON_THRESHOLD) / (1 - MAHOGANY_RIBBON_THRESHOLD)) * MAHOGANY_RIBBON_DARK
            : 0

        const lum = 1 + grainSigned * MAHOGANY_GRAIN_AMP - ribbonDark - seamT * MAHOGANY_SEAM_DARK

        const i = (rowOffset + x) * 4
        data[i] = Math.round(clamp01(MAHOGANY_BASE_R * lum) * 255)
        data[i + 1] = Math.round(clamp01(MAHOGANY_BASE_G * lum) * 255)
        data[i + 2] = Math.round(clamp01(MAHOGANY_BASE_B * lum) * 255)
        data[i + 3] = 255

        hField[rowOffset + x] = grainSigned * MAHOGANY_GRAIN_HEIGHT_AMP - seamT * MAHOGANY_SEAM_GROOVE
      }
    }
    heightField = hField
  })

  const normal = buildTexture({ width, height, colorSpace: 'linear' }, (data, w, h) => {
    heightToNormal(heightField as Float32Array, w, h, MAHOGANY_NORMAL_STRENGTH, data)
    for (let i = 3; i < data.length; i += 4) data[i] = 255
  })

  return { albedo, normal }
}

// ================================ teak =====================================

const TEAK_BASE_R = 0.68
const TEAK_BASE_G = 0.6
const TEAK_BASE_B = 0.48

const TEAK_GRAIN_PERIOD_U = 4
const TEAK_GRAIN_PERIOD_V = 20
const TEAK_GRAIN_OCTAVES = 2
const TEAK_GRAIN_AMP = 0.05
const TEAK_GRAIN_HEIGHT_AMP = 0.4

const TEAK_PLANK_TONE_AMP = 0.06
const TEAK_CAULK_WIDTH_PX = 2
const TEAK_CAULK_R = 0.03
const TEAK_CAULK_G = 0.03
const TEAK_CAULK_B = 0.03
const TEAK_CAULK_GROOVE = 1.6

const TEAK_NORMAL_STRENGTH = 2.6

export const buildTeakDeck = (opts?: { width?: number; height?: number; plankWidthPx?: number }): WoodMaps => {
  const width = opts?.width ?? 1024
  const height = opts?.height ?? 1024
  const targetPitch = Math.max(4, opts?.plankWidthPx ?? 22)
  // Snap the pitch so an integer number of planks divides the texture height
  // exactly -- otherwise the caulk pattern is cut off at the RepeatWrapping
  // seam and the top/bottom edge shows a visible half-plank.
  const plankRows = Math.max(1, Math.round(height / targetPitch))
  const pitch = height / plankRows

  let heightField: Float32Array | null = null

  const albedo = buildTexture({ width, height, colorSpace: 'srgb' }, (data, w, h) => {
    const hField = new Float32Array(w * h)
    for (let y = 0; y < h; y++) {
      const posInPlank = mod(y, pitch)
      const isCaulk = posInPlank < TEAK_CAULK_WIDTH_PX
      const plankIndex = Math.floor(y / pitch)
      const tone = 1 + (hash2(plankIndex, 0, 55) - 0.5) * 2 * TEAK_PLANK_TONE_AMP
      const v = (y + 0.5) / h
      const rowOffset = y * w

      for (let x = 0; x < w; x++) {
        const i = (rowOffset + x) * 4
        if (isCaulk) {
          data[i] = Math.round(TEAK_CAULK_R * 255)
          data[i + 1] = Math.round(TEAK_CAULK_G * 255)
          data[i + 2] = Math.round(TEAK_CAULK_B * 255)
          data[i + 3] = 255
          hField[rowOffset + x] = -TEAK_CAULK_GROOVE
          continue
        }

        const u = (x + 0.5) / w
        const grain = fbm(
          u * TEAK_GRAIN_PERIOD_U,
          v * TEAK_GRAIN_PERIOD_V,
          TEAK_GRAIN_PERIOD_U,
          TEAK_GRAIN_PERIOD_V,
          TEAK_GRAIN_OCTAVES,
          83,
        )
        const grainSigned = (grain - 0.5) * 2
        const lum = tone * (1 + grainSigned * TEAK_GRAIN_AMP)

        data[i] = Math.round(clamp01(TEAK_BASE_R * lum) * 255)
        data[i + 1] = Math.round(clamp01(TEAK_BASE_G * lum) * 255)
        data[i + 2] = Math.round(clamp01(TEAK_BASE_B * lum) * 255)
        data[i + 3] = 255

        hField[rowOffset + x] = grainSigned * TEAK_GRAIN_HEIGHT_AMP
      }
    }
    heightField = hField
  })

  const normal = buildTexture({ width, height, colorSpace: 'linear' }, (data, w, h) => {
    heightToNormal(heightField as Float32Array, w, h, TEAK_NORMAL_STRENGTH, data)
    for (let i = 3; i < data.length; i += 4) data[i] = 255
  })

  return { albedo, normal }
}

// ================================ spar =====================================

const SPAR_BASE_R = 0.8
const SPAR_BASE_G = 0.7
const SPAR_BASE_B = 0.5

// Grain runs the length of the spar (V, texture-vertical): low frequency
// along V (long, slow-varying streaks) and high frequency across U (many
// fine parallel lines around the circumference).
const SPAR_GRAIN_PERIOD_U = 34
const SPAR_GRAIN_PERIOD_V = 3
const SPAR_GRAIN_OCTAVES = 2
const SPAR_GRAIN_AMP = 0.035
const SPAR_GRAIN_HEIGHT_AMP = 0.35

const SPAR_LINE_PERIOD_U = 5
const SPAR_LINE_THRESHOLD = 0.68
const SPAR_LINE_DARK = 0.12
const SPAR_LINE_HEIGHT_AMP = 0.2

const SPAR_NORMAL_STRENGTH = 3.2

export const buildSparWood = (opts?: { width?: number; height?: number }): WoodMaps => {
  const width = opts?.width ?? 512
  const height = opts?.height ?? 1024

  let heightField: Float32Array | null = null

  const albedo = buildTexture({ width, height, colorSpace: 'srgb' }, (data, w, h) => {
    const hField = new Float32Array(w * h)
    for (let y = 0; y < h; y++) {
      const v = (y + 0.5) / h
      const rowOffset = y * w
      for (let x = 0; x < w; x++) {
        const u = (x + 0.5) / w

        const grain = fbm(
          u * SPAR_GRAIN_PERIOD_U,
          v * SPAR_GRAIN_PERIOD_V,
          SPAR_GRAIN_PERIOD_U,
          SPAR_GRAIN_PERIOD_V,
          SPAR_GRAIN_OCTAVES,
          211,
        )
        const grainSigned = (grain - 0.5) * 2

        const line = fbm(u * SPAR_LINE_PERIOD_U, v, SPAR_LINE_PERIOD_U, 1, 1, 613)
        const lineDip = line > SPAR_LINE_THRESHOLD ? (line - SPAR_LINE_THRESHOLD) / (1 - SPAR_LINE_THRESHOLD) : 0

        const lum = 1 + grainSigned * SPAR_GRAIN_AMP - lineDip * SPAR_LINE_DARK

        const i = (rowOffset + x) * 4
        data[i] = Math.round(clamp01(SPAR_BASE_R * lum) * 255)
        data[i + 1] = Math.round(clamp01(SPAR_BASE_G * lum) * 255)
        data[i + 2] = Math.round(clamp01(SPAR_BASE_B * lum) * 255)
        data[i + 3] = 255

        hField[rowOffset + x] = grainSigned * SPAR_GRAIN_HEIGHT_AMP - lineDip * SPAR_LINE_HEIGHT_AMP
      }
    }
    heightField = hField
  })

  const normal = buildTexture({ width, height, colorSpace: 'linear' }, (data, w, h) => {
    heightToNormal(heightField as Float32Array, w, h, SPAR_NORMAL_STRENGTH, data)
    for (let i = 3; i < data.length; i += 4) data[i] = 255
  })

  return { albedo, normal }
}
