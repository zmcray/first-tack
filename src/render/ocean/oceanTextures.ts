import { DataTexture, LinearMipmapLinearFilter, RGBAFormat, RepeatWrapping, UnsignedByteType } from 'three'

/**
 * Procedurally generated tiling textures for the ocean surface.
 *
 * Generated rather than shipped for two reasons. The stock
 * `three/examples/textures/waternormals.jpg` is not in the npm package at all
 * (it lives only in the three GitHub repo), and more importantly a hand-authored
 * tile is a fixed frequency content: here the octave structure is chosen to sit
 * exactly where the geometric wave field stops (~2 m wavelength) and carry the
 * band below it, so the two halves of the surface meet without a gap or an
 * overlap.
 *
 * Everything is built on periodic value noise. Periodicity is not a nicety —
 * these are sampled with RepeatWrapping across kilometres of water, and a
 * lattice that does not wrap puts a visible seam on every tile boundary.
 */

/** Hash of an integer lattice point to [0,1). Stable across runs and machines. */
const latticeValue = (x: number, y: number, period: number, salt: number): number => {
  // Wrap first, so the lattice is genuinely periodic and the tile seam vanishes.
  const wx = ((x % period) + period) % period
  const wy = ((y % period) + period) % period
  const s = Math.sin(wx * 127.1 + wy * 311.7 + salt * 74.7) * 43758.5453
  return s - Math.floor(s)
}

/** Smoothstep-interpolated periodic value noise at lattice resolution `period`. */
const valueNoise = (u: number, v: number, period: number, salt: number): number => {
  const x = u * period
  const y = v * period
  const x0 = Math.floor(x)
  const y0 = Math.floor(y)
  const fx = x - x0
  const fy = y - y0
  const sx = fx * fx * (3 - 2 * fx)
  const sy = fy * fy * (3 - 2 * fy)

  const n00 = latticeValue(x0, y0, period, salt)
  const n10 = latticeValue(x0 + 1, y0, period, salt)
  const n01 = latticeValue(x0, y0 + 1, period, salt)
  const n11 = latticeValue(x0 + 1, y0 + 1, period, salt)

  const a = n00 + (n10 - n00) * sx
  const b = n01 + (n11 - n01) * sx
  return a + (b - a) * sy
}

/** Fractal sum of periodic value noise. Octave periods double, so all wrap. */
const fbm = (u: number, v: number, basePeriod: number, octaves: number, salt: number): number => {
  let sum = 0
  let amp = 1
  let norm = 0
  for (let o = 0; o < octaves; o++) {
    sum += amp * valueNoise(u, v, basePeriod * 2 ** o, salt + o * 13)
    norm += amp
    amp *= 0.52
  }
  return sum / norm
}

/**
 * Ridged noise: fBm folded about its midpoint so the maxima become creases.
 * Foam does not sit in smooth blobs, it sits in torn filaments, and the ridged
 * form is what gives it that stringy structure instead of an airbrushed cloud.
 */
const ridged = (u: number, v: number, basePeriod: number, octaves: number, salt: number): number => {
  let sum = 0
  let amp = 1
  let norm = 0
  for (let o = 0; o < octaves; o++) {
    const n = valueNoise(u, v, basePeriod * 2 ** o, salt + o * 29)
    sum += amp * (1 - Math.abs(n * 2 - 1))
    norm += amp
    amp *= 0.5
  }
  return sum / norm
}

/**
 * Periodic Worley (cellular) noise. Returns the distance to the nearest feature
 * point, in units of one cell edge, and — through `out` — the distance to the
 * second nearest.
 *
 * This is the function that decides whether foam reads as foam. Value noise, at
 * every octave count and every ridge fold, produces smooth blobs with soft
 * gaussian shoulders: airbrushed smoke. Foam is not that. It is a packed raft of
 * BUBBLES with hard little edges and torn holes between the clumps, and a
 * cellular basis is the only cheap noise whose level sets are closed cells of a
 * characteristic SIZE. Inverted, F1 gives the bubble masses; F2 - F1 gives the
 * thin bright walls between them, which is where most of the granularity the eye
 * actually reads lives.
 *
 * Periodic for the same reason everything else here is: this tile is repeated
 * across kilometres of water and a non-wrapping cell lattice seams on every tile
 * boundary.
 */
const worley = (
  u: number,
  v: number,
  cells: number,
  salt: number,
  out: { second: number },
): number => {
  const x = u * cells
  const y = v * cells
  const cx = Math.floor(x)
  const cy = Math.floor(y)
  let f1 = 8
  let f2 = 8
  for (let oy = -1; oy <= 1; oy++) {
    for (let ox = -1; ox <= 1; ox++) {
      const gx = cx + ox
      const gy = cy + oy
      // Jitter the feature point inside its cell. Not to the corners: a fully
      // jittered lattice produces occasional near-coincident points whose cells
      // collapse to slivers, and slivers read as scratches rather than bubbles.
      const jx = 0.15 + 0.7 * latticeValue(gx, gy, cells, salt)
      const jy = 0.15 + 0.7 * latticeValue(gx, gy, cells, salt + 91)
      const dx = gx + jx - x
      const dy = gy + jy - y
      const d = Math.sqrt(dx * dx + dy * dy)
      if (d < f1) {
        f2 = f1
        f1 = d
      } else if (d < f2) {
        f2 = d
      }
    }
  }
  out.second = f2
  return f1
}

/** Scratch for {@link worley}'s second return value; module-scope so the
 *  texture bake (a quarter of a million samples) allocates nothing per pixel. */
const worleyScratch = { second: 0 }

/**
 * Domain warp for the cellular lookups.
 *
 * A Worley cell's level sets are circles, so an inverted-F1 field left alone is
 * a field of round dots — at sea it reads as polka dots or as scattered
 * confetti, which is exactly the shape foam never has. Displacing the lookup by
 * a low-frequency noise before evaluating the cells tears them into irregular,
 * lobed blobs at essentially no cost, and it is the single cheapest thing that
 * makes a cellular basis stop looking generated.
 *
 * The warp noise is itself periodic, and adding a period-1 function to `u`
 * leaves the composition period-1, so the tile still wraps.
 */
const WARP_CELLS = 0.55
const warped = (
  u: number,
  v: number,
  cells: number,
  salt: number,
  out: { u: number; v: number },
): { u: number; v: number } => {
  // Warp at a quarter of the cell frequency: coarse enough to move whole cells
  // around rather than just roughening their rims.
  const period = Math.max(2, Math.round(cells / 4))
  const amp = WARP_CELLS / cells
  out.u = u + (valueNoise(u, v, period, salt + 7) - 0.5) * amp
  out.v = v + (valueNoise(u, v, period, salt + 17) - 0.5) * amp
  return out
}

const warpScratch = { u: 0, v: 0 }

/** Bubble mass: inverted F1, so each cell's interior is a solid clump. */
const bubbles = (u: number, v: number, cells: number, salt: number): number => {
  const w = warped(u, v, cells, salt, warpScratch)
  const f1 = worley(w.u, w.v, cells, salt, worleyScratch)
  return Math.max(0, 1 - f1 * 1.35)
}

/** Hermite ramp, used to stretch a noise basis onto the full 0..1 byte range. */
const smoothstep = (edge0: number, edge1: number, x: number): number => {
  const t = Math.min(1, Math.max(0, (x - edge0) / (edge1 - edge0)))
  return t * t * (3 - 2 * t)
}

/** Bubble walls: the F2 - F1 ridge, thin and bright where two cells meet. */
const bubbleWalls = (u: number, v: number, cells: number, salt: number): number => {
  const w = warped(u, v, cells, salt, warpScratch)
  const f1 = worley(w.u, w.v, cells, salt, worleyScratch)
  return Math.max(0, 1 - (worleyScratch.second - f1) * 2.6)
}

const OCEAN_TEXTURE_SIZE = 512

const finish = (data: Uint8Array, size: number): DataTexture => {
  const texture = new DataTexture(data, size, size, RGBAFormat, UnsignedByteType)
  texture.wrapS = RepeatWrapping
  texture.wrapT = RepeatWrapping
  // Mips matter more than usual here: this tile is sampled at grazing incidence
  // across hundreds of metres, and without them the far water turns into a
  // crawling moire the moment the camera moves a centimetre.
  texture.generateMipmaps = true
  texture.minFilter = LinearMipmapLinearFilter
  texture.needsUpdate = true
  return texture
}

/**
 * Sub-geometric ripple normals. RG hold the tangent-space normal's xy; B holds
 * a slow, decorrelated mask used to modulate glitter so the specular sparkle
 * clusters into patches the way wind-ruffled water does, instead of dusting the
 * whole surface evenly.
 */
export const createRippleNormalTexture = (size = OCEAN_TEXTURE_SIZE): DataTexture => {
  const data = new Uint8Array(size * size * 4)
  const texel = 1 / size
  // Central differences on the fBm height. The step is one texel, so the slope
  // this encodes is exactly what the tile can represent — a smaller step would
  // manufacture detail the mip chain immediately throws away.
  const height = (u: number, v: number): number =>
    fbm(u, v, 8, 5, 1) * 0.78 + ridged(u, v, 16, 3, 5) * 0.22

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = x * texel
      const v = y * texel
      const hx = height(u + texel, v) - height(u - texel, v)
      const hy = height(u, v + texel) - height(u, v - texel)

      // Slope scale is the one free parameter: it sets how "rough" the
      // sub-geometric band reads. Tuned so grazing reflections shatter without
      // the surface turning to sandpaper.
      const scale = 5.5
      let nx = -hx * scale
      let ny = -hy * scale
      const inv = 1 / Math.sqrt(nx * nx + ny * ny + 1)
      nx *= inv
      ny *= inv

      const i = (y * size + x) * 4
      data[i] = Math.round((nx * 0.5 + 0.5) * 255)
      data[i + 1] = Math.round((ny * 0.5 + 0.5) * 255)
      data[i + 2] = Math.round(inv * 255)
      data[i + 3] = Math.round(fbm(u, v, 3, 3, 41) * 255)
    }
  }
  return finish(data, size)
}

/**
 * Foam, shared by the ocean's whitecaps and by everything the boat's wake lays
 * down (`render/wake`). One tile for both on purpose: wake foam and whitecap
 * foam are the same substance, and the fastest way to make a wake look pasted on
 * is to give it a different grain from the sea it sits in.
 *
 *   R  bubble mass — three octaves of cellular noise, the granular clumps
 *   G  patch mask — where foam exists at all, coarse and torn
 *   B  bubble walls — the fine bright rims that make a raft read as BUBBLES
 *   A  slow field for drift and threshold variation
 *
 * This replaces a ridged-value-noise tile that produced long silky filaments.
 * Combed along one direction by the shader's drift, those read as airbrushed
 * smoke: continuous, directional, and with a soft gaussian shoulder on every
 * edge. Real foam has none of those properties — it is patchy, it is granular at
 * a size you can name, and its edges are torn rather than faded. Cellular noise
 * is what supplies all three; see {@link worley}.
 *
 * Four decorrelated scales in one tile is still what defeats the "obviously
 * tiled" tell: the shader samples this at three world scales and combines them
 * multiplicatively, and with independent channels no two samples line up into a
 * recognisable repeat.
 */
export const createFoamTexture = (size = OCEAN_TEXTURE_SIZE): DataTexture => {
  const data = new Uint8Array(size * size * 4)
  const texel = 1 / size
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = x * texel
      const v = y * texel

      // Three cell sizes an octave and a half apart. The coarse layer sets the
      // clump structure, the fine ones granulate it; a single scale gives an
      // obviously regular polka-dot field.
      //
      // Combined with max(), not a weighted sum. A sum of cellular octaves has a
      // mean near a third of its ceiling and a peak that needs all three octaves
      // to crest together, so the channel ends up crammed into the bottom of the
      // byte range — and a shader that thresholds against it can then never make
      // foam appear at all without also dusting flat water. max() keeps the
      // peaks where the peaks are, and reads as clumps rather than as haze.
      const mass = Math.max(
        bubbles(u, v, 11, 11),
        Math.max(bubbles(u, v, 27, 19) * 0.88, bubbles(u, v, 61, 29) * 0.75),
      )
      // Stretched onto a usable range so the shader's dissolve threshold has
      // somewhere to sit. The edges are picked against the basis's MEASURED
      // percentiles (foamCoverage.test.ts pins them): a channel that saturates
      // is as useless as one that never leaves the floor, because in both cases
      // the shader's threshold has no gradient to bite on and foam becomes a
      // hard on/off decal.
      const clumps = smoothstep(0.36, 0.80, mass)

      // Where foam is ALLOWED. Cellular again rather than fBm, because a real
      // foam raft has a torn perimeter with fingers and holes, not a soft
      // gradient — this is what stops whitecaps running unbroken along a crest.
      const raft = smoothstep(0.3, 1.05, bubbles(u, v, 5, 23) * 0.8 + fbm(u, v, 3, 3, 31) * 0.6)

      // The rims. Kept in their own channel so the shader can add them on top of
      // the mass at a different world scale; overlaid at the same scale they
      // would simply outline the clumps and read as a cartoon. Deliberately the
      // sparsest channel — rims are a highlight, and a rim everywhere is just a
      // brightness offset.
      const walls = Math.min(1, bubbleWalls(u, v, 34, 37) * 0.5 + bubbleWalls(u, v, 78, 43) * 0.35)

      const drift = fbm(u, v, 2, 2, 53)

      const i = (y * size + x) * 4
      data[i] = Math.round(clumps * 255)
      data[i + 1] = Math.round(raft * 255)
      data[i + 2] = Math.round(walls * 255)
      data[i + 3] = Math.round(drift * 255)
    }
  }
  return finish(data, size)
}
