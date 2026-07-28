import { ClampToEdgeWrapping, type DataTexture } from 'three'
import { buildTexture, fbm, heightToNormal } from './procTexture'

/**
 * Procedural sailcloth albedo + normal, baked once per sail in sail-parameter
 * space: u=0 luff -> u=1 leech, v=0 foot -> v=1 head, where the whole v=1 edge
 * degenerates to the head point. The texture is painted once across that
 * space (ClampToEdgeWrapping, not tiled) so corners land exactly on tack
 * (0,0), clew (1,0) and the head patch.
 *
 * Chord compensation: at height v the sail's real chord is ~chordAtFootM *
 * (1 - v) metres, shrinking to nothing at the head, while u always spans that
 * *local* chord (u=0..1 at every v). So a texel step du at height v covers
 * du * chordAtFootM * (1-v) metres, not a v-independent distance. Any feature
 * with a fixed physical size (weave pitch, patch radius) must therefore scale
 * its *u*-frequency by chordTaper(v) = max(1-v, eps): more cycles near the
 * wide foot, fewer near the point, so a photographed sail's weave doesn't
 * read as stretched at the foot and crushed at the head. (chordTaper is used
 * as a multiplier on frequency below; it is algebraically the reciprocal of
 * the "1/(1-v)" compensation factor quoted in the design brief — dividing by
 * that factor is what actually keeps physical wavelength constant, since
 * multiplying by it instead would make the weave *finer* toward the head,
 * the opposite of the effect being compensated for.)
 *
 * Perf: albedo and normal share almost every feature test (weave, seams,
 * patches, battens, tape). They are computed together in ONE pass over the
 * pixels -- writing straight into the albedo buffer plus a stashed height
 * field / alpha array for the normal pass -- rather than run twice, which
 * roughly halves the cost of what is the most expensive generator here.
 */

export interface SailclothMaps {
  albedo: DataTexture
  normal: DataTexture
}

interface SailParams {
  chordAtFootM: number
  luffLengthM: number
  panelSpacingM: number
  battenCount: number
}

const clamp = (x: number, lo: number, hi: number): number => (x < lo ? lo : x > hi ? hi : x)
const clamp01 = (x: number): number => (x < 0 ? 0 : x > 1 ? 1 : x)
const lerp = (a: number, b: number, t: number): number => a + (b - a) * t
/** Generic smoothstep: works with edge0 > edge1 too (gives a falling ramp). */
const smoothstep = (edge0: number, edge1: number, x: number): number => {
  const t = clamp01((x - edge0) / (edge1 - edge0))
  return t * t * (3 - 2 * t)
}
/** True (always non-negative) modulo, unlike JS `%` on negative operands. */
const mod = (a: number, n: number): number => a - Math.floor(a / n) * n

const SAIL_EPS = 0.05
const chordTaper = (v: number): number => Math.max(1 - v, SAIL_EPS)

// --- base cloth color (~#f2ece0) --------------------------------------
const BASE_R = 0.949
const BASE_G = 0.925
const BASE_B = 0.878

// --- weave: fine interleaved twill, a whisper of luminance modulation --
// True ~1.5 mm thread pitch would need ~2400 cycles across a 3.6 m foot in a
// 1024 px row (< 1 px/cycle) -- unresolvable and just aliases to noise. This
// coarser virtual pitch is chosen to stay a few px/cycle at the default
// resolution (so mipmapping doesn't just flatten it to gray) while still
// reading as "fine weave" at normal camera distance.
const WEAVE_VIRTUAL_PITCH_M = 0.024
const WEAVE_ALBEDO_AMP = 0.01
const WEAVE_HEIGHT_AMP = 0.3

// --- panel seams: constant-v bands every panelSpacingM up the luff ------
const PANEL_CORE_HALF_M = 0.006 // ~12 mm double-stitched band
const PANEL_HILITE_HALF_M = 0.008 // outer edge of the ~2 mm overlap highlight
const SEAM_DARK_AMOUNT = 0.045
const SEAM_HILITE_AMOUNT = 0.014
const SEAM_HEIGHT_AMP = 3.2 // seams are the strongest height feature

// --- corner reinforcement patches (tack, clew) + head patch --------------
const PATCH_RADIUS_FRACS = [0.155, 0.105, 0.065] // of chordAtFootM, outer -> inner
const PATCH_TRANSITION_M = 0.018
const PATCH_LAYER_DARK = 0.02 // per stacked layer
const PATCH_LAYER_HEIGHT = 0.9
const PATCH_DASH_PITCH_M = 0.007 // stitch dash pitch around each ring
const PATCH_DASH_BAND_M = 0.0032
const PATCH_DASH_HEIGHT = 0.8
const PATCH_WARM_R = 0.012
const PATCH_WARM_G = -0.004
const PATCH_WARM_B = -0.016

const HEAD_PATCH_START_V = 0.92 // top ~8% of the sail
const HEAD_PATCH_DARK = 0.03
const HEAD_PATCH_HEIGHT = 1.1

// --- batten pockets: leech (u=1) inboard to u=0.45 ------------------------
const BATTEN_WIDTH_M = 0.09
const BATTEN_U_START = 0.45
const BATTEN_V_MIN = 0.18
const BATTEN_V_MAX = 0.86
const BATTEN_DARK = 0.028
const BATTEN_POCKET_HEIGHT = 0.5
const BATTEN_EDGE_HEIGHT = 0.7
const BATTEN_RIDGE_HALF_M = 0.01 // the batten itself, inside the pocket
const BATTEN_RIDGE_HEIGHT = 1.15

// --- leech tabling / luff tape --------------------------------------------
const LEECH_TAPE_U0 = 0.985
const LEECH_TAPE_U1 = 0.996
const LUFF_TAPE_U0 = 0.012
const LUFF_TAPE_U1 = 0.002
const TAPE_DARK = 0.035
const TAPE_HEIGHT = 0.5

// --- large-scale soiling / age ---------------------------------------------
const SOIL_PERIOD_U = 3
const SOIL_PERIOD_V = 5
const SOIL_OCTAVES = 1 // subtle ±3% large-scale variation; one octave reads fine at this amplitude
const SOIL_AMP = 0.03
const SOIL_SEED = 907

// --- wrinkle fans: sheet load radiates creases from the clew, weaker from
// the tack (the "foot shelf"). Formula per the design brief: a sinusoid in
// the angle from the corner, exponentially damped with radial distance.
const CLEW_WRINKLE_FREQ = 7
const CLEW_WRINKLE_AMP = 0.16
const CLEW_WRINKLE_FALLOFF_FRAC = 0.26
const TACK_WRINKLE_FREQ = 3
const TACK_WRINKLE_AMP = 0.07
const TACK_WRINKLE_FALLOFF_FRAC = 0.3

// Real sailcloth in a photo is nearly white; keep every *structural* albedo
// contribution inside +-8% of the base value. Stitch dashes are allowed to
// cut deeper (applied after this clamp) since they read as fine dark marks,
// not a gradient.
const MAX_STRUCTURAL_DEVIATION = 0.08
const DASH_DARK_AMOUNT = 0.16

const NORMAL_STRENGTH = 1.15

// Backlight transmission density baked into the normal map's alpha (see
// sails.ts FRAGMENT_GLSL): lower alpha = more cloth layers = less light gets
// through when the sail is lit from behind, so seams/patches/battens read as
// darker lines against the glowing open cloth.
const ALPHA_OPEN = 255
const ALPHA_PATCH = 70
const ALPHA_SEAM = 110
const ALPHA_BATTEN_POCKET = 110
const ALPHA_BATTEN_CORE = 90

const headPatchMask = (v: number): number => smoothstep(HEAD_PATCH_START_V, 1, v)

/**
 * Layer count (0..3, continuous) and dashed-stitch-ring strength (0..1) for
 * one corner, in a single pass over the 3 ring radii. `atan2` is only paid
 * for on the rare pixel that actually lands inside a ~3 mm dash band, not
 * every pixel within the patch.
 */
const cornerOut = new Float64Array(2) // [layers, dash] -- reused, no per-pixel alloc
const sampleCorner = (duM: number, dvM: number, rM: number, chordAtFootM: number): Float64Array => {
  // Cheap reject: most of the sail is far outside even the outermost ring,
  // so skip the loop (and any chance of an atan2) for the common case.
  if (rM > PATCH_RADIUS_FRACS[0] * chordAtFootM + PATCH_TRANSITION_M) {
    cornerOut[0] = 0
    cornerOut[1] = 0
    return cornerOut
  }
  let layers = 0
  let dash = 0
  let angle = Number.NaN
  for (let i = 0; i < PATCH_RADIUS_FRACS.length; i++) {
    const r = PATCH_RADIUS_FRACS[i] * chordAtFootM
    layers += smoothstep(r + PATCH_TRANSITION_M, r - PATCH_TRANSITION_M, rM)
    const d = rM > r ? rM - r : r - rM
    if (d < PATCH_DASH_BAND_M) {
      if (Number.isNaN(angle)) angle = Math.atan2(dvM, duM)
      const cyclePos = mod(angle * r, PATCH_DASH_PITCH_M)
      if (cyclePos < PATCH_DASH_PITCH_M * 0.5) {
        const edgeFade = 1 - d / PATCH_DASH_BAND_M
        if (edgeFade > dash) dash = edgeFade
      }
    }
  }
  cornerOut[0] = layers
  cornerOut[1] = dash
  return cornerOut
}

/**
 * out = [pocketInside, edgeStitch, battenRidge], each 0..1. Pockets never
 * overlap (their v-spacing is much wider than their width), so only the
 * nearest pocket by index can possibly be non-zero -- no need to loop and
 * max over all of them.
 */
const battenOutShared = new Float64Array(3)
const sampleBattens = (u: number, uChordM: number, v: number, p: SailParams): Float64Array => {
  const out = battenOutShared
  out[0] = 0
  out[1] = 0
  out[2] = 0
  if (u < BATTEN_U_START || p.battenCount <= 0) return out

  const step = p.battenCount > 1 ? (BATTEN_V_MAX - BATTEN_V_MIN) / (p.battenCount - 1) : 0
  let idx = 0
  if (p.battenCount > 1) {
    idx = Math.round((v - BATTEN_V_MIN) / step)
    if (idx < 0) idx = 0
    else if (idx > p.battenCount - 1) idx = p.battenCount - 1
  }
  const vCenter = p.battenCount > 1 ? BATTEN_V_MIN + idx * step : (BATTEN_V_MIN + BATTEN_V_MAX) / 2
  const dvM = Math.abs(v - vCenter) * p.luffLengthM

  const halfW = BATTEN_WIDTH_M / 2
  out[0] = 1 - smoothstep(halfW * 0.75, halfW, dvM)

  const edgeDist = Math.abs(dvM - halfW)
  if (edgeDist < PATCH_DASH_BAND_M) {
    const cyclePos = mod(uChordM, PATCH_DASH_PITCH_M)
    if (cyclePos < PATCH_DASH_PITCH_M * 0.5) out[1] = 1 - edgeDist / PATCH_DASH_BAND_M
  }

  out[2] = 1 - smoothstep(BATTEN_RIDGE_HALF_M * 0.7, BATTEN_RIDGE_HALF_M, dvM)
  return out
}

const tapeMask = (u: number): number =>
  Math.max(smoothstep(LEECH_TAPE_U0, LEECH_TAPE_U1, u), smoothstep(LUFF_TAPE_U0, LUFF_TAPE_U1, u))

// Soiling is low-frequency by construction (SOIL_PERIOD_U/V are small
// integers) but naively sampling fbm at every one of ~2M texels dominated the
// per-pixel cost. Bake it to a small grid once and bilinear-sample instead --
// visually identical at this amplitude, far cheaper than a hash per pixel.
const SOIL_GRID_W = 48
const SOIL_GRID_H = 80
const buildSoilGrid = (): Float64Array => {
  const grid = new Float64Array(SOIL_GRID_W * SOIL_GRID_H)
  for (let gy = 0; gy < SOIL_GRID_H; gy++) {
    const v = gy / (SOIL_GRID_H - 1)
    for (let gx = 0; gx < SOIL_GRID_W; gx++) {
      const u = gx / (SOIL_GRID_W - 1)
      const n = fbm(u * SOIL_PERIOD_U, v * SOIL_PERIOD_V, SOIL_PERIOD_U, SOIL_PERIOD_V, SOIL_OCTAVES, SOIL_SEED)
      grid[gy * SOIL_GRID_W + gx] = (n - 0.5) * 2 * SOIL_AMP
    }
  }
  return grid
}

const sampleSoilGrid = (grid: Float64Array, u: number, v: number): number => {
  const gx = u * (SOIL_GRID_W - 1)
  const gy = v * (SOIL_GRID_H - 1)
  const x0 = gx | 0
  const y0 = gy | 0
  const x1 = x0 + 1 < SOIL_GRID_W ? x0 + 1 : x0
  const y1 = y0 + 1 < SOIL_GRID_H ? y0 + 1 : y0
  const fx = gx - x0
  const fy = gy - y0
  const row0 = y0 * SOIL_GRID_W
  const row1 = y1 * SOIL_GRID_W
  const a = grid[row0 + x0] + (grid[row0 + x1] - grid[row0 + x0]) * fx
  const b = grid[row1 + x0] + (grid[row1 + x1] - grid[row1 + x0]) * fx
  return a + (b - a) * fy
}

const cornerWrinkleHeight = (
  duM: number,
  dvM: number,
  rM: number,
  diag: number,
  freq: number,
  amp: number,
  falloffFrac: number,
): number => amp * Math.sin(freq * Math.atan2(dvM, duM)) * Math.exp(-rM / (falloffFrac * diag))

interface SailFields {
  heightField: Float32Array
  alpha: Uint8Array
}

/**
 * Single combined pass: writes albedo bytes directly into `data`, and
 * returns the height field + alpha bytes the normal-map pass needs. Doing
 * both maps' shared feature evaluation once, instead of once per map, is
 * what keeps this inside the overall texture-build time budget.
 */
const writeSailclothAlbedoAndFields = (data: Uint8Array, width: number, height: number, p: SailParams): SailFields => {
  const heightField = new Float32Array(width * height)
  const alpha = new Uint8Array(width * height)
  const diag = Math.hypot(p.chordAtFootM, p.luffLengthM)
  const soilGrid = buildSoilGrid()

  // Per-column constants, hoisted out of the row loop.
  const uCol = new Float64Array(width)
  const tapeCol = new Float64Array(width)
  for (let x = 0; x < width; x++) {
    const u = (x + 0.5) / width
    uCol[x] = u
    tapeCol[x] = tapeMask(u)
  }

  for (let y = 0; y < height; y++) {
    const v = (y + 0.5) / height
    const dvM = v * p.luffLengthM
    const taper = chordTaper(v)
    const chordM = p.chordAtFootM * taper

    const sDist = (() => {
      const seamPos = mod(dvM, p.panelSpacingM)
      return Math.min(seamPos, p.panelSpacingM - seamPos)
    })()
    const seamDark = 1 - smoothstep(0, PANEL_CORE_HALF_M, sDist)
    const seamHilite = (1 - seamDark) * (1 - smoothstep(PANEL_CORE_HALF_M, PANEL_HILITE_HALF_M, sDist))
    const headMask = headPatchMask(v)

    // Weave: the cross-thread (v) component is constant across the whole
    // row, and the along-u component's angular frequency only depends on v
    // -- both hoisted here instead of recomputed per pixel.
    const weaveVValue = Math.sin((2 * Math.PI * p.luffLengthM * v) / WEAVE_VIRTUAL_PITCH_M)
    const weaveUAngFreq = (2 * Math.PI * chordM) / WEAVE_VIRTUAL_PITCH_M

    const rowOffset = y * width

    for (let x = 0; x < width; x++) {
      const u = uCol[x]

      const duTackM = u * chordM
      const rTackM = Math.sqrt(duTackM * duTackM + dvM * dvM)
      const duClewM = duTackM - chordM // (u - 1) * chordM
      const rClewM = Math.sqrt(duClewM * duClewM + dvM * dvM)

      const tack = sampleCorner(duTackM, dvM, rTackM, p.chordAtFootM)
      const layersTack = tack[0]
      const dashTack = tack[1]
      const clew = sampleCorner(duClewM, dvM, rClewM, p.chordAtFootM)
      const layersClew = clew[0]
      const dashClew = clew[1]
      const layers = layersTack > layersClew ? layersTack : layersClew
      const dash = dashTack > dashClew ? dashTack : dashClew

      const battens = sampleBattens(u, duTackM, v, p)

      // ---- albedo ----
      const weaveU = Math.sin(weaveUAngFreq * u)
      let lum = 1 + WEAVE_ALBEDO_AMP * weaveU + WEAVE_ALBEDO_AMP * weaveVValue
      lum += -SEAM_DARK_AMOUNT * seamDark + SEAM_HILITE_AMOUNT * seamHilite
      lum -= layers * PATCH_LAYER_DARK
      lum -= headMask * HEAD_PATCH_DARK
      lum -= battens[0] * BATTEN_DARK
      lum -= tapeCol[x] * TAPE_DARK
      lum += sampleSoilGrid(soilGrid, u, v)

      lum = 1 + clamp(lum - 1, -MAX_STRUCTURAL_DEVIATION, MAX_STRUCTURAL_DEVIATION)
      lum -= Math.max(dash, battens[1]) * DASH_DARK_AMOUNT

      const patchW = layers / PATCH_RADIUS_FRACS.length < 1 ? layers / PATCH_RADIUS_FRACS.length : 1
      const warmScale = patchW + headMask * 0.6
      const r = clamp01(BASE_R * lum + warmScale * PATCH_WARM_R)
      const g = clamp01(BASE_G * lum + warmScale * PATCH_WARM_G)
      const b = clamp01(BASE_B * lum + warmScale * PATCH_WARM_B)

      const i = (rowOffset + x) * 4
      data[i] = (r * 255 + 0.5) | 0
      data[i + 1] = (g * 255 + 0.5) | 0
      data[i + 2] = (b * 255 + 0.5) | 0
      data[i + 3] = 255

      // ---- height (for the normal map) ----
      let h = WEAVE_HEIGHT_AMP * (0.6 * weaveU + 0.4 * weaveVValue)
      h += seamDark * SEAM_HEIGHT_AMP // reuse the same core ridge profile as the albedo darkening
      h += layers * PATCH_LAYER_HEIGHT
      h += dash * PATCH_DASH_HEIGHT
      h += headMask * HEAD_PATCH_HEIGHT
      h += battens[0] * BATTEN_POCKET_HEIGHT
      h += battens[1] * BATTEN_EDGE_HEIGHT
      h += battens[2] * BATTEN_RIDGE_HEIGHT
      h += tapeCol[x] * TAPE_HEIGHT
      h += cornerWrinkleHeight(duClewM, dvM, rClewM, diag, CLEW_WRINKLE_FREQ, CLEW_WRINKLE_AMP, CLEW_WRINKLE_FALLOFF_FRAC)
      h += cornerWrinkleHeight(duTackM, dvM, rTackM, diag, TACK_WRINKLE_FREQ, TACK_WRINKLE_AMP, TACK_WRINKLE_FALLOFF_FRAC)
      heightField[rowOffset + x] = h

      // ---- transmission density -> alpha; lowest (most opaque) wins ----
      let a = ALPHA_OPEN
      const patchAlpha = lerp(ALPHA_OPEN, ALPHA_PATCH, clamp(layers / PATCH_RADIUS_FRACS.length, 0, 1))
      if (patchAlpha < a) a = patchAlpha
      const headAlpha = lerp(ALPHA_OPEN, ALPHA_PATCH, headMask)
      if (headAlpha < a) a = headAlpha
      const seamAlpha = lerp(ALPHA_OPEN, ALPHA_SEAM, seamDark)
      if (seamAlpha < a) a = seamAlpha
      const pocketAlpha = lerp(ALPHA_OPEN, ALPHA_BATTEN_POCKET, battens[0])
      if (pocketAlpha < a) a = pocketAlpha
      const coreAlpha = lerp(ALPHA_OPEN, ALPHA_BATTEN_CORE, battens[2])
      if (coreAlpha < a) a = coreAlpha
      alpha[rowOffset + x] = (clamp(a, 0, 255) + 0.5) | 0
    }
  }

  return { heightField, alpha }
}

export const buildSailclothMaps = (opts?: {
  width?: number
  height?: number
  chordAtFootM?: number
  luffLengthM?: number
  panelSpacingM?: number
  battenCount?: number
}): SailclothMaps => {
  const width = opts?.width ?? 1024
  const height = opts?.height ?? 2048
  const params: SailParams = {
    chordAtFootM: opts?.chordAtFootM ?? 3.6,
    luffLengthM: opts?.luffLengthM ?? 9.0,
    panelSpacingM: opts?.panelSpacingM ?? 0.85,
    battenCount: opts?.battenCount ?? 4,
  }

  let fields: SailFields | null = null

  // Not tiled: this is one bespoke bake across the whole sail, so clamp
  // instead of repeat -- repeating would smear the leech tape onto the luff.
  const albedo = buildTexture(
    { width, height, colorSpace: 'srgb', wrapS: ClampToEdgeWrapping, wrapT: ClampToEdgeWrapping },
    (data, w, h) => {
      fields = writeSailclothAlbedoAndFields(data, w, h, params)
    },
  )

  const normal = buildTexture(
    { width, height, colorSpace: 'linear', wrapS: ClampToEdgeWrapping, wrapT: ClampToEdgeWrapping },
    (data, w, h) => {
      const f = fields as SailFields
      for (let idx = 0; idx < w * h; idx++) data[idx * 4 + 3] = f.alpha[idx]
      heightToNormal(f.heightField, w, h, NORMAL_STRENGTH, data)
    },
  )

  return { albedo, normal }
}
