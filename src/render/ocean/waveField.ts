/**
 * The ocean's wave field: a sum of Gerstner (trochoidal) waves whose amplitudes
 * come from a Pierson-Moskowitz spectrum for the current wind.
 *
 * This module is deliberately three-free and side-effect-free. It is the SINGLE
 * definition of where the sea surface is, and both consumers read it:
 *
 *   - the CPU, through {@link oceanDisplacement} / {@link oceanNormal}, so a hull
 *     can be floated on the surface;
 *   - the GPU, through the packed {@link OceanWaveTable} uploaded verbatim as
 *     shader uniforms and summed by the GLSL in `waveGLSL.ts`.
 *
 * There is no second wave formula anywhere. The GPU does not re-derive the
 * waves from wind — it is handed the very Float32Array the CPU sums, with the
 * component order fixed by {@link OCEAN_WAVE_STRIDE} and mirrored one-to-one by
 * the GLSL swizzles. That matters because the boat will float on the CPU field
 * while the player looks at the GPU field: any disagreement is a hull that
 * swims through its own water, and this project's named bug class is exactly
 * this kind of two-implementations-of-one-truth drift.
 *
 * Frame: three world space, Y up. Wave directions live in the XZ plane and are
 * stored as unit (dirX, dirZ). The sim's compass wind angle is converted once,
 * in {@link oceanParamsFromWind}, and never re-derived downstream.
 */

/** Deep-water dispersion uses g; the sea is not shallow anywhere in this game. */
const GRAVITY = 9.81

/**
 * How many Gerstner components the field carries. Fixed (not derived from
 * params) because it is also the GLSL array size: the shader is compiled once
 * and the table is re-uploaded when the wind changes, so the count can never
 * vary at runtime. 20 spans roughly six octaves of wavelength, which is enough
 * for swell + wind sea + chop to read as three distinct scales.
 */
export const OCEAN_WAVE_COUNT = 20

/**
 * Floats per wave in the packed table. The layout is two vec4s, matching how
 * the GLSL declares the uniform arrays (`uWaveA[i]`, `uWaveB[i]`):
 *
 *   [0] dirX      [1] dirZ      [2] amplitude  [3] wavenumber   -> uWaveA
 *   [4] omega     [5] phase     [6] Q*A        [7] wavelength   -> uWaveB
 *
 * `Q*A` is pre-multiplied rather than storing Q, because every consumer wants
 * the product (horizontal pinch is Q*A*cos, and the tangent terms are Q*A*k);
 * carrying Q alone would mean the CPU and GPU each doing the same multiply and
 * each being a place to get it wrong. `wavelength` is redundant with the
 * wavenumber but is what the GPU's distance-LOD weight compares against, and a
 * division per wave per vertex is worth avoiding.
 */
export const OCEAN_WAVE_STRIDE = 8

/** Index offsets into a wave's 8-float slot. Shared by the CPU sum and tests. */
export const WAVE_DIR_X = 0
export const WAVE_DIR_Z = 1
export const WAVE_AMPLITUDE = 2
export const WAVE_WAVENUMBER = 3
export const WAVE_OMEGA = 4
export const WAVE_PHASE = 5
export const WAVE_QA = 6
export const WAVE_WAVELENGTH = 7

/**
 * Everything that shapes the sea. Wind is the physical driver; the rest are
 * art-direction dials that scale a physically-derived spectrum rather than
 * replacing it, so "turn the waves up" never produces a sea that could not
 * exist.
 */
export interface OceanParams {
  /** True wind speed (m/s). Sets the peak wavelength and the total energy. */
  readonly windSpeedMs: number
  /**
   * Direction the waves TRAVEL, as a three-world XZ angle measured from -Z
   * (north) toward +X (east) — i.e. the same handedness as the render frame's
   * yaw. Produced from the sim's compass wind by {@link oceanParamsFromWind};
   * do not compute it at a call site.
   */
  readonly waveHeadingRad: number
  /** Conditions chop, 0..1. Adds short-wave energy and steepens crests. */
  readonly chop: number
  /** Global amplitude multiplier. 1 = the physical Pierson-Moskowitz height. */
  readonly amplitudeScale: number
  /**
   * Fraction of the fully-developed peak wavelength the sea actually peaks at.
   *
   * A fully developed Pierson-Moskowitz sea under a 17-knot breeze peaks around
   * 70 m, which at close range is a slow ocean roll with no crest structure at
   * all — technically correct and visually dead. Real coastal water is almost
   * never fully developed: limited fetch and duration hold the peak much
   * shorter for the same wind, which is why a lake or a bay in a fresh breeze
   * looks so much busier than the open Atlantic at the same speed. This is that
   * fetch limitation as one number, and it is the single most important control
   * over whether the sea reads as "sailing water" or "empty ocean".
   */
  readonly peakWavelengthScale: number
  /**
   * Total Gerstner steepness, 0..1. This is the SUM of every component's
   * Q*A*k, so it is also the loop-forming bound: at 1.0 the sharpest crests are
   * exactly cusped, and above 1.0 the surface folds through itself. Kept below
   * 1 for that reason, not for taste.
   */
  readonly steepness: number
  /**
   * Angle (rad) between the wind sea and the long swell. Real open water almost
   * never has one direction: a swell running across the wind chop is what stops
   * the surface reading as corduroy, and it is the cheapest single change that
   * makes a wave field look photographed rather than generated.
   */
  readonly swellOffsetRad: number
  /** Extra amplitude on the three longest (swell) components. */
  readonly swellBoost: number
}

export const DEFAULT_OCEAN_PARAMS: OceanParams = {
  windSpeedMs: 9,
  waveHeadingRad: 0,
  chop: 0,
  amplitudeScale: 1,
  peakWavelengthScale: 0.42,
  steepness: 0.82,
  swellOffsetRad: 0.62,
  swellBoost: 1.35,
}

/**
 * Sim compass wind (0 = FROM north, positive clockwise) to the render-frame
 * heading waves travel along.
 *
 * Two conversions happen here and nowhere else. First, wind blows TOWARD the
 * reciprocal of the direction it comes from, so the wave heading is the wind
 * bearing + pi. Second, the render frame puts north at -Z and east at +X
 * (frameAdapter.ts), which is the convention {@link waveDirection} decodes. Any
 * sign fix belongs in this function plus its test, never at a call site.
 */
export const oceanParamsFromWind = (
  windSpeedMs: number,
  windFromRad: number,
  chop: number,
  overrides: Partial<OceanParams> = {},
): OceanParams => ({
  ...DEFAULT_OCEAN_PARAMS,
  windSpeedMs,
  waveHeadingRad: windFromRad + Math.PI,
  chop,
  ...overrides,
})

/** Unit XZ direction for a render-frame heading: -Z is north, +X is east. */
const waveDirection = (headingRad: number): readonly [number, number] => [
  Math.sin(headingRad),
  0 - Math.cos(headingRad),
]

/**
 * Deterministic hash in [0,1). Used for per-component phase and directional
 * jitter. Deterministic matters more than statistical quality: the table is
 * rebuilt whenever the wind changes, and a wave field that reshuffled its
 * phases on every rebuild would make the whole sea jump.
 */
const hash01 = (index: number, salt: number): number => {
  const s = Math.sin(index * 127.1 + salt * 311.7) * 43758.5453
  return s - Math.floor(s)
}

/**
 * Pierson-Moskowitz energy density at angular frequency `omega` for a fully
 * developed sea under `windSpeedMs`. Standard form; the constants are the
 * published ones, not tuned.
 */
const pmSpectrum = (omega: number, windSpeedMs: number): number => {
  const peak = (0.855 * GRAVITY) / windSpeedMs
  const ratio = peak / omega
  return ((0.0081 * GRAVITY * GRAVITY) / omega ** 5) * Math.exp(-1.25 * ratio ** 4)
}

/** Peak wavelength (m) of a fully developed sea. */
const peakWavelength = (windSpeedMs: number): number => {
  const peak = (0.855 * GRAVITY) / windSpeedMs
  return (2 * Math.PI * GRAVITY) / (peak * peak)
}

/** Inverse of {@link peakWavelength}: the wind whose fully-developed sea peaks
 *  at this wavelength. Used to evaluate the spectrum's SHAPE at a fetch-limited
 *  peak while the total height stays tied to the real wind. */
const windForPeakWavelength = (wavelength: number): number =>
  0.855 * Math.sqrt((GRAVITY * wavelength) / (2 * Math.PI))

/**
 * Significant wave height (m) for a fully developed sea. The classic
 * Hs = 0.0246 U^2. This is what the spectrum is normalised TO, so the sea's
 * height stays honest to the wind even though its peak wavelength is
 * art-directed by `peakWavelengthScale`.
 */
const fullyDevelopedHeight = (windSpeedMs: number): number => 0.0246 * windSpeedMs * windSpeedMs

/**
 * Shortest component the GEOMETRY carries. Anything finer is left to the
 * fragment shader's detail normals: a 0.4 m ripple cannot be tessellated at
 * any sane vertex budget, it aliases into noise the moment the camera backs
 * off, and it moves nothing a seven-metre keelboat can feel. Keeping the
 * geometric field band-limited here is what lets the CPU and GPU agree exactly
 * in the near field (see the LOD note in `waveGLSL.ts`).
 */
export const MIN_GEOMETRIC_WAVELENGTH_M = 2.2

/** Wind floor. At literal zero the spectrum's peak wavelength diverges. */
const MIN_WIND_MS = 1.5

/** Components 0..2 are the swell band: longest, most directional, boosted. */
const SWELL_COMPONENTS = 3

/** The packed field, ready to sum on the CPU or upload to the GPU verbatim. */
export interface OceanWaveTable {
  /** OCEAN_WAVE_COUNT * OCEAN_WAVE_STRIDE floats, laid out as documented above. */
  readonly data: Float32Array
  readonly count: number
  /** Significant wave height (m) the table actually realises. Foam thresholds
   *  and the camera's spray cues scale off this rather than off raw wind. */
  readonly significantHeightM: number
  /** The params this table was built from, for cache invalidation. */
  readonly params: OceanParams
}

/**
 * Build the wave table for a set of conditions.
 *
 * Wavelengths run in a geometric progression from ~2.5x the spectral peak (the
 * long swell) down to {@link MIN_GEOMETRIC_WAVELENGTH_M}. Each component's
 * amplitude is sqrt(2 * S(omega) * domega) — the correct discretisation of a
 * continuous spectrum into a finite wave sum — so the relative sizes of swell,
 * wind sea and chop are physical and only the overall scale is art-directed.
 *
 * Directions fan out around the wind with a spread that WIDENS toward short
 * wavelengths (long swell arrives from one place; chop comes from everywhere),
 * and the swell band is rotated off the wind entirely by `swellOffsetRad`.
 */
export const buildOceanWaveTable = (params: OceanParams): OceanWaveTable => {
  const wind = Math.max(MIN_WIND_MS, params.windSpeedMs)
  const data = new Float32Array(OCEAN_WAVE_COUNT * OCEAN_WAVE_STRIDE)

  // Shape and scale are decoupled on purpose. The spectrum's SHAPE is evaluated
  // at a shorter, fetch-limited peak (`peakWavelengthScale`), which is what puts
  // energy into the 5-30 m band the eye actually reads as waves; the total
  // energy is then renormalised to the height the REAL wind would raise. Left
  // coupled, shortening the peak would also flatten the sea to nothing.
  const peakM = peakWavelength(wind) * params.peakWavelengthScale
  const shapeWind = windForPeakWavelength(peakM)

  const longest = 3.2 * peakM
  const shortest = Math.min(MIN_GEOMETRIC_WAVELENGTH_M, longest * 0.5)
  // Geometric so each component sits a constant ratio below the last: equal
  // spacing in log-wavelength is equal spacing in "octave", which is how the
  // eye reads scale.
  const ratio = (shortest / longest) ** (1 / (OCEAN_WAVE_COUNT - 1))

  // Pass 1: amplitudes and wavenumbers from the spectrum. Steepness is a global
  // budget shared across components, so it needs the totals before it can be
  // distributed — hence two passes.
  const amplitudes = new Float32Array(OCEAN_WAVE_COUNT)
  const wavenumbers = new Float32Array(OCEAN_WAVE_COUNT)
  const pinchWeights = new Float32Array(OCEAN_WAVE_COUNT)
  let pinchBudget = 0
  let variance = 0

  for (let i = 0; i < OCEAN_WAVE_COUNT; i++) {
    const wavelength = longest * ratio ** i
    const k = (2 * Math.PI) / wavelength
    const omega = Math.sqrt(GRAVITY * k)

    // Width of this component's slice of the spectrum, in omega. Half-steps to
    // either neighbour, so adjacent slices tile the band without overlap.
    const kLo = (2 * Math.PI) / (wavelength * ratio ** -0.5)
    const kHi = (2 * Math.PI) / (wavelength * ratio ** 0.5)
    const dOmega = Math.abs(Math.sqrt(GRAVITY * kHi) - Math.sqrt(GRAVITY * kLo))

    let amp = Math.sqrt(2 * pmSpectrum(omega, shapeWind) * dOmega)
    if (i < SWELL_COMPONENTS) amp *= params.swellBoost
    // Chop is short-wave energy: it lifts the tail of the band without
    // touching the swell, which is what a gust actually does to a sea surface.
    const shortness = i / (OCEAN_WAVE_COUNT - 1)
    amp *= 1 + params.chop * 0.85 * shortness ** 1.5

    amplitudes[i] = amp
    wavenumbers[i] = k
    // Short waves are more nearly sinusoidal than long ones at the same
    // steepness budget, so they claim less of it. Without this the ripple band
    // gets cusped and reads as tinfoil.
    pinchWeights[i] = Math.min(1, Math.max(0.2, wavelength / 9))
    variance += 0.5 * amp * amp
  }

  // Renormalise the whole band to the height the real wind raises. Chop lifts
  // it a little further, because a gusting sea is genuinely a taller one and
  // not merely a rearranged one.
  const targetHeight = fullyDevelopedHeight(wind) * params.amplitudeScale * (1 + 0.25 * params.chop)
  const targetVariance = (targetHeight / 4) ** 2
  const normalise = variance > 0 ? Math.sqrt(targetVariance / variance) : 0
  variance = targetVariance

  for (let i = 0; i < OCEAN_WAVE_COUNT; i++) {
    amplitudes[i] *= normalise
    pinchBudget += pinchWeights[i] * amplitudes[i] * wavenumbers[i]
  }

  // A single scale that makes sum(Q_i * A_i * k_i) === params.steepness, so the
  // no-self-intersection bound is enforced by construction rather than hoped for.
  const pinchScale = pinchBudget > 0 ? params.steepness / pinchBudget : 0

  for (let i = 0; i < OCEAN_WAVE_COUNT; i++) {
    const k = wavenumbers[i]
    const amp = amplitudes[i]
    const wavelength = (2 * Math.PI) / k

    const shortness = i / (OCEAN_WAVE_COUNT - 1)
    const spread = 0.1 + 1.05 * shortness ** 0.7
    const jitter = spread * (2 * hash01(i, 3) - 1)
    const base =
      i < SWELL_COMPONENTS ? params.waveHeadingRad + params.swellOffsetRad : params.waveHeadingRad
    const [dx, dz] = waveDirection(base + jitter)

    const o = i * OCEAN_WAVE_STRIDE
    data[o + WAVE_DIR_X] = dx
    data[o + WAVE_DIR_Z] = dz
    data[o + WAVE_AMPLITUDE] = amp
    data[o + WAVE_WAVENUMBER] = k
    data[o + WAVE_OMEGA] = Math.sqrt(GRAVITY * k)
    data[o + WAVE_PHASE] = hash01(i, 7) * Math.PI * 2
    data[o + WAVE_QA] = pinchScale * pinchWeights[i] * amp
    data[o + WAVE_WAVELENGTH] = wavelength
  }

  return {
    data,
    count: OCEAN_WAVE_COUNT,
    // Hs = 4 * sqrt(variance) for a Gaussian sea.
    significantHeightM: 4 * Math.sqrt(variance),
    params,
  }
}

/**
 * One-slot memo. Every CPU sample and every frame's uniform upload asks for the
 * table of the current conditions, and rebuilding 20 components (with sin, exp
 * and pow per component) per query would dominate a buoyancy solver's cost.
 * Conditions change slowly, so a single slot hits essentially always.
 */
let cachedTable: OceanWaveTable | null = null

const sameParams = (a: OceanParams, b: OceanParams): boolean =>
  a.windSpeedMs === b.windSpeedMs &&
  a.waveHeadingRad === b.waveHeadingRad &&
  a.chop === b.chop &&
  a.amplitudeScale === b.amplitudeScale &&
  a.peakWavelengthScale === b.peakWavelengthScale &&
  a.steepness === b.steepness &&
  a.swellOffsetRad === b.swellOffsetRad &&
  a.swellBoost === b.swellBoost

/** The table for these params, rebuilt only when they actually change. */
export const oceanWaveTable = (params: OceanParams): OceanWaveTable => {
  if (cachedTable && sameParams(cachedTable.params, params)) return cachedTable
  cachedTable = buildOceanWaveTable(params)
  return cachedTable
}

/**
 * Gerstner displacement of the surface point whose REST position is (x, z).
 *
 * Returns the offset [dx, dy, dz] to add to (x, 0, z). Note that a Gerstner
 * surface moves horizontally as well as vertically — that horizontal pinch is
 * what gives crests their sharp, forward-leaning silhouette — so this is NOT
 * "the height at (x, z)". For the height of the water directly above a world
 * point (what a hull wants), use {@link oceanSurfaceHeight}, which inverts the
 * mapping.
 */
export const oceanDisplacement = (
  x: number,
  z: number,
  t: number,
  params: OceanParams,
  out: [number, number, number] = [0, 0, 0],
): [number, number, number] => oceanDisplacementFromTable(oceanWaveTable(params), x, z, t, out)

/** {@link oceanDisplacement} against an already-built table (hot-loop form). */
export const oceanDisplacementFromTable = (
  table: OceanWaveTable,
  x: number,
  z: number,
  t: number,
  out: [number, number, number] = [0, 0, 0],
): [number, number, number] => {
  const d = table.data
  let dx = 0
  let dy = 0
  let dz = 0
  for (let i = 0; i < table.count; i++) {
    const o = i * OCEAN_WAVE_STRIDE
    const dirX = d[o + WAVE_DIR_X]
    const dirZ = d[o + WAVE_DIR_Z]
    const theta =
      d[o + WAVE_WAVENUMBER] * (dirX * x + dirZ * z) + d[o + WAVE_OMEGA] * t + d[o + WAVE_PHASE]
    const qa = d[o + WAVE_QA]
    dx += qa * dirX * Math.cos(theta)
    dz += qa * dirZ * Math.cos(theta)
    dy += d[o + WAVE_AMPLITUDE] * Math.sin(theta)
  }
  out[0] = dx
  out[1] = dy
  out[2] = dz
  return out
}

/**
 * Analytic surface normal at the rest position (x, z).
 *
 * Derived, not finite-differenced: the two surface tangents dP/dx and dP/dz are
 * exact derivatives of the Gerstner sum, so this is the same expression the
 * vertex shader evaluates and the two cannot drift apart the way a CPU central
 * difference and a GPU cross product would.
 */
export const oceanNormal = (
  x: number,
  z: number,
  t: number,
  params: OceanParams,
  out: [number, number, number] = [0, 0, 0],
): [number, number, number] => oceanNormalFromTable(oceanWaveTable(params), x, z, t, out)

/** {@link oceanNormal} against an already-built table (hot-loop form). */
export const oceanNormalFromTable = (
  table: OceanWaveTable,
  x: number,
  z: number,
  t: number,
  out: [number, number, number] = [0, 0, 0],
): [number, number, number] => {
  const d = table.data
  // Tangents of the displaced surface with respect to the REST coordinates.
  // Seeded with the identity because dP/dx of an undisplaced plane is (1,0,0).
  let txx = 1
  let txy = 0
  let txz = 0
  let tzx = 0
  let tzy = 0
  let tzz = 1

  for (let i = 0; i < table.count; i++) {
    const o = i * OCEAN_WAVE_STRIDE
    const dirX = d[o + WAVE_DIR_X]
    const dirZ = d[o + WAVE_DIR_Z]
    const k = d[o + WAVE_WAVENUMBER]
    const theta = k * (dirX * x + dirZ * z) + d[o + WAVE_OMEGA] * t + d[o + WAVE_PHASE]
    const s = Math.sin(theta)
    const c = Math.cos(theta)
    const ak = d[o + WAVE_AMPLITUDE] * k
    const qak = d[o + WAVE_QA] * k

    txx -= qak * dirX * dirX * s
    txy += ak * dirX * c
    txz -= qak * dirZ * dirX * s
    tzx -= qak * dirX * dirZ * s
    tzy += ak * dirZ * c
    tzz -= qak * dirZ * dirZ * s
  }

  // n = normalize(cross(dP/dz, dP/dx)). Cross in this order (not the other) so
  // an undisplaced plane yields +Y rather than -Y.
  let nx = tzy * txz - tzz * txy
  let ny = tzz * txx - tzx * txz
  let nz = tzx * txy - tzy * txx
  const inv = 1 / Math.sqrt(nx * nx + ny * ny + nz * nz)
  nx *= inv
  ny *= inv
  nz *= inv

  out[0] = nx
  out[1] = ny
  out[2] = nz
  return out
}

/**
 * Determinant of the horizontal Jacobian of the rest -> displaced mapping.
 *
 * 1 on flat water; it falls toward 0 where the Gerstner pinch compresses
 * surface area, which is precisely where a real wave is about to break. This is
 * the physical driver for whitecap foam — foam appears where the water is
 * actually folding, not wherever a noise texture says so — and the GPU computes
 * the identical quantity from the identical table.
 */
export const oceanJacobian = (x: number, z: number, t: number, params: OceanParams): number =>
  oceanJacobianFromTable(oceanWaveTable(params), x, z, t)

/** {@link oceanJacobian} against an already-built table (hot-loop form). */
export const oceanJacobianFromTable = (
  table: OceanWaveTable,
  x: number,
  z: number,
  t: number,
): number => {
  const d = table.data
  let jxx = 1
  let jzz = 1
  let jxz = 0
  for (let i = 0; i < table.count; i++) {
    const o = i * OCEAN_WAVE_STRIDE
    const dirX = d[o + WAVE_DIR_X]
    const dirZ = d[o + WAVE_DIR_Z]
    const k = d[o + WAVE_WAVENUMBER]
    const theta = k * (dirX * x + dirZ * z) + d[o + WAVE_OMEGA] * t + d[o + WAVE_PHASE]
    const qak = d[o + WAVE_QA] * k * Math.sin(theta)
    jxx -= qak * dirX * dirX
    jzz -= qak * dirZ * dirZ
    jxz -= qak * dirX * dirZ
  }
  return jxx * jzz - jxz * jxz
}

/**
 * Water height directly above the WORLD point (x, z).
 *
 * The Gerstner map sends rest coordinates to displaced ones, so finding the
 * surface above a fixed world column means inverting it. Fixed-point iteration
 * converges fast here because the horizontal displacement is bounded by the
 * steepness budget (< 1 by construction), which makes the map a contraction —
 * three iterations put the residual well under a centimetre at sailing wave
 * heights, and this is the entry point a buoyancy solver should call.
 */
export const oceanSurfaceHeight = (
  x: number,
  z: number,
  t: number,
  params: OceanParams,
  iterations = 3,
): number => {
  const table = oceanWaveTable(params)
  const scratch: [number, number, number] = [0, 0, 0]
  let restX = x
  let restZ = z
  for (let i = 0; i < iterations; i++) {
    oceanDisplacementFromTable(table, restX, restZ, t, scratch)
    restX = x - scratch[0]
    restZ = z - scratch[2]
  }
  oceanDisplacementFromTable(table, restX, restZ, t, scratch)
  return scratch[1]
}

/** Rest coordinates whose displaced position sits above the world column (x, z). */
export const oceanRestCoordinates = (
  x: number,
  z: number,
  t: number,
  params: OceanParams,
  iterations = 3,
): readonly [number, number] => {
  const table = oceanWaveTable(params)
  const scratch: [number, number, number] = [0, 0, 0]
  let restX = x
  let restZ = z
  for (let i = 0; i < iterations; i++) {
    oceanDisplacementFromTable(table, restX, restZ, t, scratch)
    restX = x - scratch[0]
    restZ = z - scratch[2]
  }
  return [restX, restZ]
}
