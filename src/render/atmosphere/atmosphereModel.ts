/**
 * The single physical description of this world's air.
 *
 * Everything atmospheric in the render layer is derived from the constants in
 * this file: the sky dome shader, the colour of the key light, the hemisphere
 * fill, the directional distance haze, and the ambient term the clouds are lit
 * by. That is deliberate. The project's named bug class is the same quantity
 * recomputed in three places and drifting apart; a golden-hour scene has exactly
 * the same failure mode in colour space — a sky tuned warm against a fog tuned
 * cool reads instantly as CG. So the numbers live once, and both the GPU (via
 * `atmosphereGlsl`) and the CPU (via `skyRadiance`) evaluate the SAME integral
 * against them.
 *
 * The model is single-scattering Rayleigh + Mie, integrated along the view ray
 * with a nested light ray at each sample — the standard analytic atmosphere. It
 * is chosen over the Preetham fit this replaces because Preetham is a curve fit
 * to a clear-sky luminance distribution: it has no sun disc, no transmittance,
 * and no way to ask it "what colour is the air 4 km that way", which is exactly
 * what the sun disc, the aerial perspective, and the cloud lighting all need.
 *
 * Units are metres and per-metre extinction. Radiance is HDR linear: values
 * around the sun run into the tens, and are expected to be tone mapped once, at
 * the very end of the post chain (see postFx.ts). Nothing here is display
 * referred, so nothing here should ever be clamped to 1.
 */

/** Physical + artistic constants shared by the CPU sampler and the shader. */
export interface AtmosphereConstants {
  /** Planet radius (m). Sets how fast the sky curves down to the horizon. */
  readonly planetRadiusM: number
  /** Top-of-atmosphere radius (m). */
  readonly atmosphereRadiusM: number
  /** Rayleigh extinction per metre, RGB. The blue of the sky lives here. */
  readonly rayleighCoeff: readonly [number, number, number]
  /** Mie (aerosol) extinction per metre. The haze/whiteness dial. */
  readonly mieCoeff: number
  /** Rayleigh density scale height (m). */
  readonly rayleighScaleHeightM: number
  /** Mie density scale height (m) — aerosols hug the surface. */
  readonly mieScaleHeightM: number
  /** Mie anisotropy: how tightly the aerosol glow hugs the sun (0..1). */
  readonly mieG: number
  /** Solar irradiance multiplier feeding the scattering integral. */
  readonly sunIntensity: number
  /** Eye height above sea level (m) the sky integral is evaluated from. */
  readonly viewHeightM: number
  /** View-ray sample count. */
  readonly viewSteps: number
  /** Light-ray sample count per view sample. */
  readonly lightSteps: number
  /**
   * Exponent of the sample-distribution warp along every ray (1 = uniform).
   *
   * This is not a quality knob, it is a correctness one. Both integrands are
   * exponentials in altitude, and on a grazing ray the path to the top of the
   * atmosphere is several hundred kilometres — so a uniform 12-step march puts
   * its FIRST sample ~20 km out and hands that one sample 40 km of sea-level
   * air. The result is a horizon that integrates to a quarter of its true
   * radiance and collapses further as the ray flattens, which is what produced
   * the hard band where the sky met the (correctly-integrated) distance haze.
   * Distributing samples as t = L*u^warp puts most of them in the first few
   * kilometres, where all the density is: at warp 3 the 12/4 march tracks a
   * 512/64 reference to within a few percent at every elevation.
   */
  readonly sampleWarp: number
  /**
   * Isotropic multiple-scattering lift, added to the Rayleigh phase.
   *
   * Single scattering is a real physical under-estimate: it counts only the
   * light that bounced once on its way to the eye, and at low sun that is a
   * minority of what a real sky delivers. The shortfall is worst exactly where
   * the phase functions are weakest — the zenith and the anti-solar sky — so
   * without this the frame comes out with a plausible sun side and a dead navy
   * everywhere else.
   */
  readonly multiScatterRayleigh: number
  /**
   * The same lift for the Mie phase, and it has to be MUCH smaller.
   *
   * Aerosol multiple scattering is real, but an isotropic Mie term is spectrally
   * flat and rides on the largest path integral in the model, so it goes
   * straight into every pixel as neutral grey. At the value this replaces it was
   * 1.6x the true Mie phase at 90deg from the sun — a milky veil over the whole
   * vault that killed the zenith blue and turned every cloud into a ghost. The
   * energy belongs in the directional aureole around the sun, not spread evenly
   * over the sky.
   */
  readonly multiScatterMie: number
}

/**
 * Coastal golden-hour air. Two dials do most of the work and are worth naming:
 *
 * `mieCoeff` is the haze, and it is a two-sided dial. At the clear-sky textbook
 * 21e-6 the sky reads as high desert — clean, hard, and nothing like air over
 * water; but Mie is spectrally grey and rides the biggest path integral in the
 * model, so every unit of it also drains colour out of the whole vault. This
 * sits just under the textbook figure and lets the DIRECTIONAL terms (the Mie
 * forward lobe, the aureole in skyDome) carry the golden-hour warmth instead.
 *
 * `mieG` is where that haze sits. High values (0.9) collapse the glow into a
 * tight halo and starve the rest of the sky; this keeps a broad forward lobe so
 * the sun side of the sky stays warm well away from the disc, which is what a
 * low-sun photograph actually shows.
 *
 * `sunIntensity` is a free scale traded against the grade's exposure, so what
 * matters is the RATIO it produces across the dome. It was set where the sky's
 * zenith, its anti-solar horizon and its sunward horizon land roughly a stop
 * apart from a real one: with the integral corrected, the old value put the
 * whole horizon ring past the ACES shoulder and every frame came back white.
 */
export const ATMOSPHERE: AtmosphereConstants = {
  planetRadiusM: 6371e3,
  atmosphereRadiusM: 6471e3,
  rayleighCoeff: [5.8e-6, 13.5e-6, 22.4e-6],
  mieCoeff: 1.6e-5,
  rayleighScaleHeightM: 8e3,
  mieScaleHeightM: 1.2e3,
  mieG: 0.68,
  sunIntensity: 30,
  viewHeightM: 20,
  viewSteps: 12,
  lightSteps: 4,
  sampleWarp: 3,
  multiScatterRayleigh: 0.045,
  multiScatterMie: 0.02,
}

const TWO_PI = Math.PI * 2

/**
 * Entry/exit parameters of a ray against a sphere centred on the origin.
 * Returns `[+inf, -inf]` on a miss so callers can test `x > y`.
 */
const raySphere = (
  ox: number,
  oy: number,
  oz: number,
  dx: number,
  dy: number,
  dz: number,
  radius: number,
): [number, number] => {
  const b = ox * dx + oy * dy + oz * dz
  const c = ox * ox + oy * oy + oz * oz - radius * radius
  const d = b * b - c
  if (d < 0) return [1e9, -1e9]
  const s = Math.sqrt(d)
  return [-b - s, -b + s]
}

/** Rayleigh phase function (unpolarized). */
const rayleighPhase = (mu: number): number => (3 / (16 * Math.PI)) * (1 + mu * mu)

/** Cornette–Shanks Mie phase — the aureole around the sun. */
const miePhase = (mu: number, g: number): number => {
  const gg = g * g
  return (
    ((3 / (8 * Math.PI)) * ((1 - gg) * (mu * mu + 1))) /
    (Math.pow(1 + gg - 2 * mu * g, 1.5) * (2 + gg))
  )
}

/**
 * Optical depth of the two media along a ray, integrated to the top of the
 * atmosphere. Shared by the light-ray inner loop and by `sunTransmittance`.
 *
 * Warped sampling (see `sampleWarp`): segment `i` spans u^warp of the path, and
 * the sample sits at its midpoint. The segment lengths still sum to the full
 * path, so the quadrature stays unbiased — it just spends its samples where the
 * air is.
 */
const opticalDepth = (
  ox: number,
  oy: number,
  oz: number,
  dx: number,
  dy: number,
  dz: number,
  steps: number,
  a: AtmosphereConstants,
): [number, number] => {
  const hit = raySphere(ox, oy, oz, dx, dy, dz, a.atmosphereRadiusM)
  if (hit[0] > hit[1]) return [0, 0]
  const length = hit[1]
  let odR = 0
  let odM = 0
  let t0 = 0
  for (let i = 0; i < steps; i++) {
    const t1 = length * Math.pow((i + 1) / steps, a.sampleWarp)
    const ds = t1 - t0
    const t = (t0 + t1) * 0.5
    t0 = t1
    const px = ox + dx * t
    const py = oy + dy * t
    const pz = oz + dz * t
    const h = Math.sqrt(px * px + py * py + pz * pz) - a.planetRadiusM
    odR += Math.exp(-h / a.rayleighScaleHeightM) * ds
    odM += Math.exp(-h / a.mieScaleHeightM) * ds
  }
  return [odR, odM]
}

/**
 * In-scattered radiance along a view ray from sea level — the colour of the sky
 * in direction `dir`. HDR linear RGB.
 *
 * This is the CPU mirror of `ATMOSPHERE_GLSL`'s `skyRadiance`. They are kept
 * step-for-step identical on purpose: the fog colour and the light colours are
 * computed here, the dome is computed there, and if the two ever disagreed the
 * horizon would show a seam between the water's haze and the sky above it.
 */
export const skyRadiance = (
  dir: readonly [number, number, number],
  sun: readonly [number, number, number],
  a: AtmosphereConstants = ATMOSPHERE,
): [number, number, number] => {
  const [dx, dy, dz] = dir
  const oy = a.planetRadiusM + a.viewHeightM
  const view = raySphere(0, oy, 0, dx, dy, dz, a.atmosphereRadiusM)
  if (view[0] > view[1]) return [0, 0, 0]

  // A downward ray terminates on the sea, not at the top of the atmosphere.
  const ground = raySphere(0, oy, 0, dx, dy, dz, a.planetRadiusM)
  const tMin = Math.max(view[0], 0)
  const tMax = ground[0] > 0 ? Math.min(view[1], ground[0]) : view[1]

  const length = tMax - tMin
  let t0 = tMin
  let odR = 0
  let odM = 0
  const totalR: [number, number, number] = [0, 0, 0]
  // Mie scattering is spectrally grey, but the light that REACHES each sample
  // is not: it has come the long way through the atmosphere and been reddened.
  // Keeping this per-channel rather than averaging is the whole difference
  // between a golden sunward horizon and a flat white one.
  const totalM: [number, number, number] = [0, 0, 0]

  const [kr, kg, kb] = a.rayleighCoeff
  const km = a.mieCoeff

  for (let i = 0; i < a.viewSteps; i++) {
    const t1 = tMin + length * Math.pow((i + 1) / a.viewSteps, a.sampleWarp)
    const ds = t1 - t0
    const t = (t0 + t1) * 0.5
    t0 = t1
    const px = dx * t
    const py = oy + dy * t
    const pz = dz * t
    const h = Math.sqrt(px * px + py * py + pz * pz) - a.planetRadiusM
    const stepR = Math.exp(-h / a.rayleighScaleHeightM) * ds
    const stepM = Math.exp(-h / a.mieScaleHeightM) * ds
    // Attenuate by the depth to the MIDDLE of this segment, not its far end.
    // With warped sampling the last segments are tens of kilometres long, and
    // charging a sample the whole of its own extinction biases the far field to
    // zero — the other half of why the old horizon integrated dark.
    const midR = odR + stepR * 0.5
    const midM = odM + stepM * 0.5
    odR += stepR
    odM += stepM

    const [lR, lM] = opticalDepth(px, py, pz, sun[0], sun[1], sun[2], a.lightSteps, a)
    const ar = Math.exp(-(kr * (midR + lR) + km * (midM + lM)))
    const ag = Math.exp(-(kg * (midR + lR) + km * (midM + lM)))
    const ab = Math.exp(-(kb * (midR + lR) + km * (midM + lM)))

    totalR[0] += stepR * ar
    totalR[1] += stepR * ag
    totalR[2] += stepR * ab
    totalM[0] += stepM * ar
    totalM[1] += stepM * ag
    totalM[2] += stepM * ab
  }

  const mu = dx * sun[0] + dy * sun[1] + dz * sun[2]
  const pr = rayleighPhase(mu) + a.multiScatterRayleigh
  const pm = miePhase(mu, a.mieG) + a.multiScatterMie
  const s = a.sunIntensity
  return [
    s * (pr * kr * totalR[0] + pm * km * totalM[0]),
    s * (pr * kg * totalR[1] + pm * km * totalM[1]),
    s * (pr * kb * totalR[2] + pm * km * totalM[2]),
  ]
}

/**
 * Fraction of the solar beam that survives the trip to the eye, per channel.
 * This is what reddens a low sun (and the key light with it) — it is not a
 * hand-picked "sunset orange", it falls out of the same extinction the sky uses.
 */
export const sunTransmittance = (
  sun: readonly [number, number, number],
  a: AtmosphereConstants = ATMOSPHERE,
): [number, number, number] => {
  const oy = a.planetRadiusM + a.viewHeightM
  const [odR, odM] = opticalDepth(0, oy, 0, sun[0], sun[1], sun[2], 16, a)
  const [kr, kg, kb] = a.rayleighCoeff
  const km = a.mieCoeff
  return [
    Math.exp(-(kr * odR + km * odM)),
    Math.exp(-(kg * odR + km * odM)),
    Math.exp(-(kb * odR + km * odM)),
  ]
}

/**
 * Unit sun direction from elevation/azimuth in degrees.
 *
 * Azimuth follows the render frame's compass convention (frameAdapter.ts): 0deg
 * puts the sun to the north, which is three's -Z, and it advances clockwise
 * looking down. Getting this wrong is invisible in a still and glaring the
 * moment the boat turns, so it is derived once, here, and never re-derived at a
 * call site.
 */
export const sunDirection = (
  elevationDeg: number,
  azimuthDeg: number,
): [number, number, number] => {
  const el = (elevationDeg / 360) * TWO_PI
  const az = (azimuthDeg / 360) * TWO_PI
  const c = Math.cos(el)
  return [c * Math.sin(az), Math.sin(el), -c * Math.cos(az)]
}

/**
 * Emit the constants as GLSL so the shader and this module cannot drift. Every
 * number the dome shader uses for scattering comes through here — there are no
 * literal extinction coefficients in the shader source.
 */
export const atmosphereGlslConstants = (a: AtmosphereConstants = ATMOSPHERE): string => /* glsl */ `
const float ATM_PLANET_R = ${a.planetRadiusM.toExponential()};
const float ATM_TOP_R = ${a.atmosphereRadiusM.toExponential()};
const vec3 ATM_K_RLH = vec3(${a.rayleighCoeff.map((v) => v.toExponential()).join(', ')});
const float ATM_K_MIE = ${a.mieCoeff.toExponential()};
const float ATM_SH_RLH = ${a.rayleighScaleHeightM.toExponential()};
const float ATM_SH_MIE = ${a.mieScaleHeightM.toExponential()};
const float ATM_MIE_G = ${a.mieG.toFixed(4)};
const float ATM_MS_RLH = ${a.multiScatterRayleigh.toFixed(5)};
const float ATM_MS_MIE = ${a.multiScatterMie.toFixed(5)};
const float ATM_WARP = ${a.sampleWarp.toFixed(3)};
const float ATM_SUN_I = ${a.sunIntensity.toFixed(4)};
const float ATM_EYE_H = ${a.viewHeightM.toFixed(2)};
#define ATM_VIEW_STEPS ${a.viewSteps}
#define ATM_LIGHT_STEPS ${a.lightSteps}
`

/**
 * The scattering integral, in GLSL. Mirrors `skyRadiance` / `sunTransmittance`
 * above step for step. Consumers prepend `atmosphereGlslConstants()`.
 */
export const ATMOSPHERE_GLSL = /* glsl */ `
vec2 atmRaySphere(vec3 ro, vec3 rd, float r) {
  float b = dot(ro, rd);
  float c = dot(ro, ro) - r * r;
  float d = b * b - c;
  if (d < 0.0) return vec2(1e9, -1e9);
  d = sqrt(d);
  return vec2(-b - d, -b + d);
}

/**
 * Optical depth (rayleigh, mie) from "ro" to the top of the atmosphere.
 * Samples are warped toward the near end of the ray (see sampleWarp): on a
 * grazing path a uniform march spends every sample in air that is already
 * exhausted and misses the dense first kilometre entirely.
 */
vec2 atmOpticalDepth(vec3 ro, vec3 rd) {
  vec2 hit = atmRaySphere(ro, rd, ATM_TOP_R);
  if (hit.x > hit.y) return vec2(0.0);
  vec2 od = vec2(0.0);
  float t0 = 0.0;
  for (int i = 0; i < ATM_LIGHT_STEPS; i++) {
    float t1 = hit.y * pow(float(i + 1) / float(ATM_LIGHT_STEPS), ATM_WARP);
    float ds = t1 - t0;
    float t = (t0 + t1) * 0.5;
    t0 = t1;
    float h = length(ro + rd * t) - ATM_PLANET_R;
    od += vec2(exp(-h / ATM_SH_RLH), exp(-h / ATM_SH_MIE)) * ds;
  }
  return od;
}

vec3 atmSunTransmittance(vec3 ro, vec3 sunDir) {
  vec2 od = atmOpticalDepth(ro, sunDir);
  return exp(-(ATM_K_RLH * od.x + ATM_K_MIE * od.y));
}

/** In-scattered sky radiance along rd, HDR linear. */
vec3 atmSkyRadiance(vec3 ro, vec3 rd, vec3 sunDir) {
  vec2 view = atmRaySphere(ro, rd, ATM_TOP_R);
  if (view.x > view.y) return vec3(0.0);
  vec2 ground = atmRaySphere(ro, rd, ATM_PLANET_R);
  float tMin = max(view.x, 0.0);
  float tMax = ground.x > 0.0 ? min(view.y, ground.x) : view.y;

  float len = tMax - tMin;
  float t0 = tMin;
  vec2 od = vec2(0.0);
  vec3 totalRlh = vec3(0.0);
  // Per-channel, not scalar: Mie scatters greyly, but the light arriving at
  // each sample has already been reddened by its own long path to get there.
  vec3 totalMie = vec3(0.0);

  for (int i = 0; i < ATM_VIEW_STEPS; i++) {
    float t1 = tMin + len * pow(float(i + 1) / float(ATM_VIEW_STEPS), ATM_WARP);
    float ds = t1 - t0;
    float t = (t0 + t1) * 0.5;
    t0 = t1;
    vec3 p = ro + rd * t;
    float h = length(p) - ATM_PLANET_R;
    vec2 stepOd = vec2(exp(-h / ATM_SH_RLH), exp(-h / ATM_SH_MIE)) * ds;
    // Midpoint depth: a warped segment can be tens of km long, and charging a
    // sample its own full extinction drives the far field to zero.
    vec2 mid = od + stepOd * 0.5;
    od += stepOd;
    vec2 lightOd = atmOpticalDepth(p, sunDir);
    vec3 attn = exp(-(ATM_K_RLH * (mid.x + lightOd.x) + ATM_K_MIE * (mid.y + lightOd.y)));
    totalRlh += stepOd.x * attn;
    totalMie += stepOd.y * attn;
  }

  float mu = dot(rd, sunDir);
  float mumu = mu * mu;
  float gg = ATM_MIE_G * ATM_MIE_G;
  float pRlh = 0.0596831 * (1.0 + mumu) + ATM_MS_RLH;
  float pMie = 0.1193662 * ((1.0 - gg) * (mumu + 1.0)) /
               (pow(1.0 + gg - 2.0 * mu * ATM_MIE_G, 1.5) * (2.0 + gg)) + ATM_MS_MIE;

  return ATM_SUN_I * (pRlh * ATM_K_RLH * totalRlh + pMie * ATM_K_MIE * totalMie);
}
`
