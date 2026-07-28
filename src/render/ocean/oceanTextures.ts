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
 * Foam. R is the primary torn-filament mask, G a coarser blotch used to break
 * up where foam appears at all, B a fine dissolve used to erode the edges so
 * foam does not end on a hard contour, A a slow field for drift variation.
 *
 * Four decorrelated scales in one tile is what defeats the "obviously tiled"
 * tell: the shader samples this at three different world scales and combines
 * them multiplicatively, and with independent channels no two samples ever line
 * up into a recognisable repeat.
 */
export const createFoamTexture = (size = OCEAN_TEXTURE_SIZE): DataTexture => {
  const data = new Uint8Array(size * size * 4)
  const texel = 1 / size
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = x * texel
      const v = y * texel
      const filaments = ridged(u, v, 6, 5, 11) ** 2.1
      const blotch = fbm(u, v, 3, 3, 23)
      const dissolve = fbm(u, v, 24, 3, 37)
      const drift = fbm(u, v, 2, 2, 53)

      const i = (y * size + x) * 4
      data[i] = Math.round(Math.min(1, filaments * 1.35) * 255)
      data[i + 1] = Math.round(blotch * 255)
      data[i + 2] = Math.round(dissolve * 255)
      data[i + 3] = Math.round(drift * 255)
    }
  }
  return finish(data, size)
}
