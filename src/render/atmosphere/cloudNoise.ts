import {
  Data3DTexture,
  DataTexture,
  LinearFilter,
  NearestFilter,
  RedFormat,
  RGBAFormat,
  RepeatWrapping,
  UnsignedByteType,
} from 'three'

/**
 * The cloud layer's noise, generated on the CPU at scene build.
 *
 * Three textures. Two of them are the cloud field itself, and the split between
 * them is the whole trick to clouds that do not tile: a small TILEABLE 3D volume carries the *shape* (billows, wisps,
 * erosion) and is repeated aggressively — at 3 km per tile nobody can see the
 * repeat because the shape only ever appears through a coverage mask — while a
 * separate, much larger 2D *weather* map decides where clouds exist at all. The
 * eye reads repetition in the large-scale layout, never in the fine detail, so
 * the layout is the thing that must be big and irregular.
 *
 * Both are periodic by construction (every hash wraps on the lattice), so there
 * is no seam at the tile boundary — a seam in the sky is a straight line across
 * the frame and is the single most CG-looking artefact this layer can produce.
 *
 * The third, `createBlueNoiseTexture`, has nothing to do with clouds as such: it
 * is the per-pixel offset the raymarch and the grade pass both dither with, and
 * it lives here because it is the same kind of thing — a small periodic mask
 * generated once at build.
 *
 * Cost: roughly 60 ms for the cloud pair on a laptop plus ~50 ms for the mask,
 * once, at scene creation. It sits alongside the existing PMREM bake in the same
 * synchronous build, so it does not add a second hitch.
 */

/** Volume resolution. 48^3 is enough once the detail octaves do the erosion. */
const SHAPE_SIZE = 48
/** Weather-map resolution. Only low frequencies live here, so this is plenty. */
const WEATHER_SIZE = 256

/** Deterministic integer hash -> [0,1). Seeded so a capture is reproducible. */
const hash1 = (n: number): number => {
  let x = n | 0
  x = Math.imul(x ^ (x >>> 16), 0x45d9f3b)
  x = Math.imul(x ^ (x >>> 16), 0x45d9f3b)
  x = x ^ (x >>> 16)
  return (x >>> 0) / 4294967296
}

/** Hash a wrapped lattice cell to a feature point inside it. */
const cellPoint = (
  ix: number,
  iy: number,
  iz: number,
  period: number,
  out: [number, number, number],
): void => {
  const x = ((ix % period) + period) % period
  const y = ((iy % period) + period) % period
  const z = ((iz % period) + period) % period
  const base = x + y * 131 + z * 17161
  out[0] = hash1(base * 3 + 1)
  out[1] = hash1(base * 3 + 2)
  out[2] = hash1(base * 3 + 3)
}

const scratchPoint: [number, number, number] = [0, 0, 0]

/**
 * Inverted Worley (cellular) noise: 1 at a feature point, 0 far from one, which
 * is what gives clouds their billowed, cauliflower edges rather than the soft
 * blobs plain Perlin produces.
 */
const worley = (x: number, y: number, z: number, period: number): number => {
  const fx = x * period
  const fy = y * period
  const fz = z * period
  const ix = Math.floor(fx)
  const iy = Math.floor(fy)
  const iz = Math.floor(fz)
  let best = 1e9
  for (let dz = -1; dz <= 1; dz++) {
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        cellPoint(ix + dx, iy + dy, iz + dz, period, scratchPoint)
        const px = ix + dx + scratchPoint[0] - fx
        const py = iy + dy + scratchPoint[1] - fy
        const pz = iz + dz + scratchPoint[2] - fz
        const d = px * px + py * py + pz * pz
        if (d < best) best = d
      }
    }
  }
  return 1 - Math.min(1, Math.sqrt(best))
}

const fade = (t: number): number => t * t * t * (t * (t * 6 - 15) + 10)
const lerp = (a: number, b: number, t: number): number => a + (b - a) * t

/** Periodic value noise on a lattice of `period` cells across the unit cube. */
const valueNoise3 = (x: number, y: number, z: number, period: number): number => {
  const fx = x * period
  const fy = y * period
  const fz = z * period
  const ix = Math.floor(fx)
  const iy = Math.floor(fy)
  const iz = Math.floor(fz)
  const tx = fade(fx - ix)
  const ty = fade(fy - iy)
  const tz = fade(fz - iz)
  const at = (dx: number, dy: number, dz: number): number => {
    const cx = (((ix + dx) % period) + period) % period
    const cy = (((iy + dy) % period) + period) % period
    const cz = (((iz + dz) % period) + period) % period
    return hash1(cx + cy * 313 + cz * 98317)
  }
  return lerp(
    lerp(lerp(at(0, 0, 0), at(1, 0, 0), tx), lerp(at(0, 1, 0), at(1, 1, 0), tx), ty),
    lerp(lerp(at(0, 0, 1), at(1, 0, 1), tx), lerp(at(0, 1, 1), at(1, 1, 1), tx), ty),
    tz,
  )
}

/** Fractal sum of value noise; the smooth backbone under the Worley billows. */
const perlinFbm = (x: number, y: number, z: number, base: number, octaves: number): number => {
  let sum = 0
  let amp = 0.5
  let period = base
  let norm = 0
  for (let i = 0; i < octaves; i++) {
    sum += valueNoise3(x, y, z, period) * amp
    norm += amp
    amp *= 0.5
    period *= 2
  }
  return sum / norm
}

/** Fractal sum of inverted Worley at successive octaves. */
const worleyFbm = (x: number, y: number, z: number, base: number): number =>
  worley(x, y, z, base) * 0.625 +
  worley(x, y, z, base * 2) * 0.25 +
  worley(x, y, z, base * 4) * 0.125

const remap = (v: number, lo: number, hi: number): number =>
  Math.min(1, Math.max(0, (v - lo) / (hi - lo)))

/**
 * The shape volume, Nubis-style channel layout:
 *   R — Perlin-Worley: the base cloud silhouette
 *   G,B,A — Worley at increasing frequency: the erosion detail
 *
 * R is the important one. Plain Perlin gives soft cotton-wool; plain Worley
 * gives popcorn. Remapping Perlin by the inverted Worley gives the connected,
 * billowing mass that reads as an actual cumulus field.
 */
export const createCloudShapeTexture = (): Data3DTexture => {
  const size = SHAPE_SIZE
  const data = new Uint8Array(size * size * size * 4)
  let i = 0
  for (let z = 0; z < size; z++) {
    const w = z / size
    for (let y = 0; y < size; y++) {
      const v = y / size
      for (let x = 0; x < size; x++) {
        const u = x / size
        const perlin = perlinFbm(u, v, w, 4, 4)
        const wf = worleyFbm(u, v, w, 4)
        // Perlin-Worley: pull the Perlin field up wherever the Worley field is
        // dense, which welds the separate billows into one connected mass.
        const pw = remap(perlin, wf - 1, 1)
        data[i++] = Math.round(pw * 255)
        data[i++] = Math.round(worleyFbm(u, v, w, 6) * 255)
        data[i++] = Math.round(worleyFbm(u, v, w, 12) * 255)
        data[i++] = Math.round(worley(u, v, w, 24) * 255)
      }
    }
  }

  const texture = new Data3DTexture(data, size, size, size)
  texture.format = RGBAFormat
  texture.type = UnsignedByteType
  texture.minFilter = LinearFilter
  texture.magFilter = LinearFilter
  texture.wrapS = RepeatWrapping
  texture.wrapT = RepeatWrapping
  texture.wrapR = RepeatWrapping
  texture.needsUpdate = true
  return texture
}

/** Periodic 2D value noise, used only for the weather map's low frequencies. */
const valueNoise2 = (x: number, y: number, period: number): number => {
  const fx = x * period
  const fy = y * period
  const ix = Math.floor(fx)
  const iy = Math.floor(fy)
  const tx = fade(fx - ix)
  const ty = fade(fy - iy)
  const at = (dx: number, dy: number): number => {
    const cx = (((ix + dx) % period) + period) % period
    const cy = (((iy + dy) % period) + period) % period
    return hash1(cx * 7919 + cy * 104729)
  }
  return lerp(lerp(at(0, 0), at(1, 0), tx), lerp(at(0, 1), at(1, 1), tx), ty)
}

const fbm2 = (x: number, y: number, base: number, octaves: number): number => {
  let sum = 0
  let amp = 0.5
  let period = base
  let norm = 0
  for (let i = 0; i < octaves; i++) {
    sum += valueNoise2(x, y, period) * amp
    norm += amp
    amp *= 0.5
    period *= 2
  }
  return sum / norm
}

/**
 * The weather map: where clouds are, and how tall.
 *   R — coverage (0 = clear sky, 1 = solid overcast)
 *   G — cloud "type" (0 = flat stratus sheet, 1 = tall cumulus)
 *
 * Deliberately not uniform: the noise is contrast-stretched so the field has
 * genuinely empty blue holes and genuinely solid banks, because an evenly
 * speckled sky is the giveaway of procedural clouds. Real fronts are patchy at
 * a scale of tens of kilometres.
 */
export const createWeatherTexture = (): DataTexture => {
  const size = WEATHER_SIZE
  const data = new Uint8Array(size * size * 4)
  let i = 0
  for (let y = 0; y < size; y++) {
    const v = y / size
    for (let x = 0; x < size; x++) {
      const u = x / size
      // Two decorrelated fields multiplied: one sets the front-scale layout,
      // the other punches holes in it. The product is patchy where a sum would
      // be uniformly grey.
      const broad = fbm2(u, v, 2, 4)
      const holes = fbm2(u + 0.37, v + 0.71, 3, 5)
      const coverage = Math.min(1, Math.max(0, (broad * 1.25 - 0.28) * (0.45 + holes * 0.9)))
      const type = fbm2(u + 0.13, v + 0.29, 2, 3)
      data[i++] = Math.round(Math.pow(coverage, 0.85) * 255)
      data[i++] = Math.round(type * 255)
      data[i++] = 0
      data[i++] = 255
    }
  }

  const texture = new DataTexture(data, size, size, RGBAFormat, UnsignedByteType)
  texture.minFilter = LinearFilter
  texture.magFilter = LinearFilter
  texture.wrapS = RepeatWrapping
  texture.wrapT = RepeatWrapping
  texture.needsUpdate = true
  return texture
}

/** Tile edge of the blue-noise mask. 64 is the usual sweet spot: big enough that
 *  the repeat is invisible at 1 px per texel, small enough to bake in ~50 ms. */
const BLUE_NOISE_SIZE = 64
/** Gaussian sigma of the void-and-cluster energy kernel, in texels. */
const BLUE_SIGMA = 1.5
/** Kernel support. Past ~3 sigma the weight is under 1% and buys nothing. */
const BLUE_RADIUS = 5

/**
 * A void-and-cluster blue-noise mask, tileable, generated at scene build.
 *
 * This exists because of what it REPLACES. Any raymarch has to offset its entry
 * point per pixel or it draws concentric rings around the view axis, and the
 * usual offsets both fail visibly here: a sin-hash is white noise and shows as
 * salt-and-pepper on every cloud edge, while interleaved gradient noise — which
 * is what was here — is a *regular* pattern, and on a slow alpha ramp it reads
 * at 100% zoom as a crosshatch weave across the whole sky. Blue noise is the
 * only offset that is both evenly distributed (so neighbouring samples cover the
 * step) and free of low-frequency structure (so nothing in it forms a pattern
 * the eye can lock onto).
 *
 * Void-and-cluster, in two loops:
 *
 *   Phase I  — starting from a relaxed binary pattern, repeatedly pull out the
 *              texel sitting in the TIGHTEST cluster and give it the next rank
 *              down. The most crowded point is the least useful, so it goes last.
 *   Phase II — then repeatedly fill the LARGEST VOID and give it the next rank
 *              up. This also covers the classic phase III: the tightest cluster
 *              of zeros is by definition the minimum of the ones' energy field
 *              (the two fields sum to a constant on a torus), so the same rule
 *              carries all the way to a full tile.
 */
export const createBlueNoiseTexture = (): DataTexture => {
  const size = BLUE_NOISE_SIZE
  const n = size * size
  const energy = new Float64Array(n)
  const ones = new Uint8Array(n)
  const rank = new Int32Array(n).fill(-1)

  // Precomputed kernel over the (2R+1)^2 neighbourhood, applied toroidally.
  const span = BLUE_RADIUS * 2 + 1
  const kernel = new Float64Array(span * span)
  for (let dy = -BLUE_RADIUS; dy <= BLUE_RADIUS; dy++) {
    for (let dx = -BLUE_RADIUS; dx <= BLUE_RADIUS; dx++) {
      kernel[(dy + BLUE_RADIUS) * span + dx + BLUE_RADIUS] = Math.exp(
        -(dx * dx + dy * dy) / (2 * BLUE_SIGMA * BLUE_SIGMA),
      )
    }
  }

  const splat = (index: number, sign: number): void => {
    const x = index % size
    const y = (index / size) | 0
    for (let dy = -BLUE_RADIUS; dy <= BLUE_RADIUS; dy++) {
      const row = ((y + dy + size) % size) * size
      const krow = (dy + BLUE_RADIUS) * span + BLUE_RADIUS
      for (let dx = -BLUE_RADIUS; dx <= BLUE_RADIUS; dx++) {
        energy[row + ((x + dx + size) % size)] += sign * kernel[krow + dx]
      }
    }
  }

  /** Index of the extreme energy among texels whose `ones` flag is `want`. */
  const extreme = (want: number, wantMax: boolean): number => {
    let best = -1
    let bestE = wantMax ? -Infinity : Infinity
    for (let i = 0; i < n; i++) {
      if (ones[i] !== want) continue
      const e = energy[i]
      if (wantMax ? e > bestE : e < bestE) {
        bestE = e
        best = i
      }
    }
    return best
  }

  // Seed with a tenth of the texels, then relax: move the worst-placed point
  // into the emptiest hole until doing so is a no-op. Deterministic hash rather
  // than Math.random so two captures of the same preset are identical.
  let placed = 0
  const target = Math.max(1, Math.round(n / 10))
  for (let i = 0; i < n && placed < target; i++) {
    if (hash1(i * 2654435761) < 0.1) {
      ones[i] = 1
      splat(i, 1)
      placed++
    }
  }
  for (let iter = 0; iter < n; iter++) {
    const cluster = extreme(1, true)
    ones[cluster] = 0
    splat(cluster, -1)
    const gap = extreme(0, false)
    if (gap === cluster) {
      ones[cluster] = 1
      splat(cluster, 1)
      break
    }
    ones[gap] = 1
    splat(gap, 1)
  }

  const initial = ones.slice()
  for (let r = placed - 1; r >= 0; r--) {
    const cluster = extreme(1, true)
    ones[cluster] = 0
    splat(cluster, -1)
    rank[cluster] = r
  }

  ones.set(initial)
  energy.fill(0)
  for (let i = 0; i < n; i++) if (ones[i]) splat(i, 1)
  for (let r = placed; r < n; r++) {
    const gap = extreme(0, false)
    ones[gap] = 1
    splat(gap, 1)
    rank[gap] = r
  }

  const data = new Uint8Array(n)
  for (let i = 0; i < n; i++) data[i] = Math.min(255, Math.floor(((rank[i] + 0.5) / n) * 256))

  const texture = new DataTexture(data, size, size, RedFormat, UnsignedByteType)
  // NEAREST and REPEAT: this is a per-pixel mask, not an image. Filtering it
  // would blur exactly the high frequencies that make it blue.
  texture.minFilter = NearestFilter
  texture.magFilter = NearestFilter
  texture.wrapS = RepeatWrapping
  texture.wrapT = RepeatWrapping
  texture.needsUpdate = true
  return texture
}
