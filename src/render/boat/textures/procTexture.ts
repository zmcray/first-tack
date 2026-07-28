import { DataTexture, LinearFilter, LinearMipmapLinearFilter, NoColorSpace, RepeatWrapping, RGBAFormat, SRGBColorSpace, UnsignedByteType } from 'three'
import type { Wrapping } from 'three'

/**
 * Shared machinery for every procedural material in src/render/boat/textures/.
 * These are baked once at boat construction (see AGENTS.md perf budget: the
 * full set must build in well under a second), so this module optimizes for
 * "cheap, deterministic, tileable" rather than photographic accuracy ... the
 * noise toolkit below is a value-noise/fbm stack, not simplex/Perlin, because
 * it is trivial to make exactly seam-free at arbitrary integer periods, which
 * matters more here than gradient-noise's nicer visual isotropy.
 */

export interface ProcTextureOptions {
  width: number
  height: number
  /** Default RepeatWrapping ... most surfaces (hull, deck, spars) tile. */
  wrapS?: Wrapping
  wrapT?: Wrapping
  /**
   * 'srgb' for anything read as a color (albedo/base-color maps); 'linear'
   * for normal, roughness, and other data maps the shader must sample
   * un-gamma-corrected. Defaults to 'srgb' since most callers build albedo.
   */
  colorSpace?: 'srgb' | 'linear'
  anisotropy?: number
}

const DEFAULT_ANISOTROPY = 8

/**
 * Allocates the RGBA byte buffer, hands it to `write` to fill in, and wraps
 * the result in a DataTexture with the sampler state every generator in this
 * folder needs (mipmapped trilinear filtering, correct color space). Centralizing
 * this means an individual generator (sailcloth.ts, wood.ts, ...) is nothing
 * more than a `write` callback ... it never touches Texture plumbing directly,
 * so that plumbing can only be gotten right once.
 */
export const buildTexture = (
  opts: ProcTextureOptions,
  write: (data: Uint8Array, width: number, height: number) => void,
): DataTexture => {
  const { width, height } = opts
  const data = new Uint8Array(width * height * 4)
  write(data, width, height)

  const texture = new DataTexture(data, width, height, RGBAFormat, UnsignedByteType)
  texture.wrapS = opts.wrapS ?? RepeatWrapping
  texture.wrapT = opts.wrapT ?? RepeatWrapping
  // Mipmapping matters more here than for hand-authored textures: these are
  // high-frequency synthetic patterns (weave, grain) that alias hard without
  // it once the hull/sails are more than a few boat-lengths from the camera.
  texture.minFilter = LinearMipmapLinearFilter
  texture.magFilter = LinearFilter
  texture.generateMipmaps = true
  texture.colorSpace = (opts.colorSpace ?? 'srgb') === 'srgb' ? SRGBColorSpace : NoColorSpace
  texture.anisotropy = opts.anisotropy ?? DEFAULT_ANISOTROPY
  texture.needsUpdate = true
  return texture
}

const smoothstep01 = (t: number): number => t * t * (3 - 2 * t)

/**
 * Deterministic 2D hash -> [0,1). Integer-mixing (not Math.random, not
 * Math.sin-based, which loses precision and shows banding at large
 * coordinates) so lattice points hash reproducibly across platforms and
 * across the two calls the determinism test makes.
 */
export const hash2 = (x: number, y: number, seed: number): number => {
  let h = Math.imul(x | 0, 374761393)
  h = Math.imul(h ^ (y | 0), 668265263)
  h = Math.imul(h ^ (seed | 0), 2246822519)
  h ^= h >>> 15
  h = Math.imul(h, 2654435761)
  h ^= h >>> 13
  return (h >>> 0) / 4294967295
}

/**
 * Smooth (smoothstep-interpolated) value noise on the integer lattice. Plain
 * bilinear-of-hash rather than gradient noise: for baked, never-recomputed
 * textures the slightly blobbier look is invisible under the fbm sums and
 * surface detail layered on top, and it is much cheaper per sample.
 */
export const valueNoise2 = (x: number, y: number, seed: number): number => {
  const x0 = Math.floor(x)
  const y0 = Math.floor(y)
  const fx = smoothstep01(x - x0)
  const fy = smoothstep01(y - y0)

  const v00 = hash2(x0, y0, seed)
  const v10 = hash2(x0 + 1, y0, seed)
  const v01 = hash2(x0, y0 + 1, seed)
  const v11 = hash2(x0 + 1, y0 + 1, seed)

  const a = v00 + (v10 - v00) * fx
  const b = v01 + (v11 - v01) * fx
  return a + (b - a) * fy
}

const wrapIndex = (v: number, period: number): number => {
  const m = v % period
  return m < 0 ? m + period : m
}

/**
 * Value noise whose integer lattice wraps at (periodX, periodY) instead of
 * running to infinity, so sampling x in [0, periodX] closes exactly on
 * itself: tileableNoise2(0, y, ...) === tileableNoise2(periodX, y, ...) bit
 * for bit, because both evaluate the same wrapped lattice corners with the
 * same (zero) interpolation fraction. periodX/periodY must be integers for
 * the wrap to land on lattice points.
 */
export const tileableNoise2 = (
  x: number,
  y: number,
  periodX: number,
  periodY: number,
  seed: number,
): number => {
  const x0 = Math.floor(x)
  const y0 = Math.floor(y)
  const fx = smoothstep01(x - x0)
  const fy = smoothstep01(y - y0)

  const xa = wrapIndex(x0, periodX)
  const xb = wrapIndex(x0 + 1, periodX)
  const ya = wrapIndex(y0, periodY)
  const yb = wrapIndex(y0 + 1, periodY)

  const v00 = hash2(xa, ya, seed)
  const v10 = hash2(xb, ya, seed)
  const v01 = hash2(xa, yb, seed)
  const v11 = hash2(xb, yb, seed)

  const a = v00 + (v10 - v00) * fx
  const b = v01 + (v11 - v01) * fx
  return a + (b - a) * fy
}

/**
 * Fractal sum of tileableNoise2 octaves, frequency doubling / amplitude
 * halving, normalized back to [0,1]. Each octave's period is the base period
 * times its frequency multiplier (still an integer, so every octave tiles
 * exactly at the same boundary as octave 0) and gets a distinct seed offset
 * so octaves don't just look like the same pattern rescaled.
 */
export const fbm = (
  x: number,
  y: number,
  periodX: number,
  periodY: number,
  octaves: number,
  seed: number,
): number => {
  let amplitude = 1
  let frequency = 1
  let sum = 0
  let maxAmplitude = 0
  for (let o = 0; o < octaves; o++) {
    sum +=
      amplitude *
      tileableNoise2(x * frequency, y * frequency, periodX * frequency, periodY * frequency, seed + o * 101)
    maxAmplitude += amplitude
    amplitude *= 0.5
    frequency *= 2
  }
  return maxAmplitude > 0 ? sum / maxAmplitude : 0
}

/**
 * Converts a tileable height field into a packed tangent-space normal map
 * (RGB only ... alpha is left exactly as it was in `out`, so callers can pack
 * their own per-texel data there, e.g. sailcloth's backlight transmission
 * density). Central differences sample with WRAPPED indices, matching
 * tileableNoise2's wrap convention, so a normal map built from a tileable
 * height field is itself seamless.
 */
export const heightToNormal = (
  height: Float32Array,
  width: number,
  height_: number,
  strength: number,
  out: Uint8Array,
): void => {
  const w = width
  const h = height_
  for (let y = 0; y < h; y++) {
    const yUp = y + 1 === h ? 0 : y + 1
    const yDown = y === 0 ? h - 1 : y - 1
    const rowUp = yUp * w
    const rowDown = yDown * w
    const row = y * w
    for (let x = 0; x < w; x++) {
      const xRight = x + 1 === w ? 0 : x + 1
      const xLeft = x === 0 ? w - 1 : x - 1

      const hL = height[row + xLeft]
      const hR = height[row + xRight]
      const hD = height[rowDown + x]
      const hU = height[rowUp + x]

      // Central-difference slope -> tangent-space normal (+Z up). Higher
      // ground to the "right"/"up" tilts the normal away from that side.
      let nx = (hL - hR) * strength
      let ny = (hD - hU) * strength
      const nz = 1
      const inv = 1 / Math.sqrt(nx * nx + ny * ny + nz * nz)
      nx *= inv
      ny *= inv
      const nzn = nz * inv

      const i = (row + x) * 4
      out[i] = Math.round((nx * 0.5 + 0.5) * 255)
      out[i + 1] = Math.round((ny * 0.5 + 0.5) * 255)
      out[i + 2] = Math.round((nzn * 0.5 + 0.5) * 255)
      // out[i + 3] intentionally untouched.
    }
  }
}
