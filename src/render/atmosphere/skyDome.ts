import {
  BackSide,
  BoxGeometry,
  Color,
  Mesh,
  ShaderMaterial,
  Vector2,
  Vector3,
} from 'three'
import { RENDER_PARAMS } from '../renderParams'
import {
  ATMOSPHERE_GLSL,
  atmosphereGlslConstants,
  skyRadiance,
  sunDirection,
  sunTransmittance,
} from './atmosphereModel'
import { createBlueNoiseTexture, createCloudShapeTexture, createWeatherTexture } from './cloudNoise'

/**
 * The sky: one dome, one draw call, four things happening in it.
 *
 * 1. The analytic atmosphere (atmosphereModel.ts) gives the gradient, the
 *    horizon desaturation, and the warm band around the sun for free — they are
 *    consequences of the scattering integral rather than a hand-painted ramp.
 * 2. A real sun disc with limb darkening and an aureole, attenuated by the same
 *    extinction the sky uses, so a low sun is red because it is *behind more
 *    air*, not because someone typed an orange.
 * 3. A raymarched cumulus layer, composited in the same shader.
 * 4. An analytic cirrus deck above it — one ray-plane hit, two fetches. A single
 *    flat cumulus slab geometrically cannot fill a vault (you cross three km of
 *    it looking up, forty looking along), so without a second deck every cloud
 *    crowds the horizon and the top of the sky is bare gradient.
 *
 * The clouds live HERE rather than on their own transparent dome because the
 * sun disc has to be occluded by them and they have to be lit by the sky behind
 * them. Two meshes would mean a blend-order problem and a second full-screen
 * pass; one shader composites in the right order by construction.
 *
 * The dome is drawn at the far plane (`gl_Position.z = gl_Position.w`) so it
 * never intersects the sea, and with `depthWrite: false` so it costs nothing in
 * the depth buffer. Output is raw HDR linear — no tone mapping happens here;
 * that is postFx.ts's job, once, at the end.
 */

export interface SkyDomeHandles {
  readonly mesh: Mesh
  /** Unit sun direction. The single source every other consumer reads. */
  readonly sun: Vector3
  /** Sky radiance at the zenith (HDR linear) — feeds the hemisphere fill. */
  readonly zenithColor: Color
  /** Sky radiance at the horizon toward the sun — the warm side of the haze. */
  readonly sunHazeColor: Color
  /** Sky radiance at the horizon away from the sun — the cool side. */
  readonly awayHazeColor: Color
  /** Direct solar colour after extinction (HDR linear) — feeds the key light. */
  readonly sunlightColor: Color
  /** Advance the wind-driven cloud drift by `dt` seconds. */
  update(dt: number): void
  dispose(): void
}

/** Unit box scaled to enclose the scene; the far-plane trick does the rest. */
const DOME_SCALE = 12000

const vertexShader = /* glsl */ `
varying vec3 vWorldPosition;

void main() {
  vWorldPosition = (modelMatrix * vec4(position, 1.0)).xyz;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  // Pin the dome to the far plane so no amount of scene scale can poke through
  // it and no depth precision is spent on it.
  gl_Position.z = gl_Position.w;
}
`

const buildFragmentShader = (): string => {
  const c = RENDER_PARAMS.sky
  const cl = c.clouds
  return /* glsl */ `
precision highp float;
precision highp sampler3D;

${atmosphereGlslConstants()}
${ATMOSPHERE_GLSL}

uniform vec3 uSunDir;
uniform vec3 uSunColor;
uniform vec3 uAmbientLow;
uniform vec3 uAmbientHigh;
uniform vec2 uCloudOffset;
uniform sampler3D uShape;
uniform sampler2D uWeather;
uniform sampler2D uBlueNoise;

varying vec3 vWorldPosition;

const float SUN_ANG_R = ${((c.sunAngularRadiusDeg * Math.PI) / 180).toExponential()};
const float SUN_DISC_I = ${c.sunDiscIntensity.toFixed(3)};
const float SUN_AUREOLE_I = ${c.sunAureoleIntensity.toFixed(4)};
const float SUN_AUREOLE_W = ${((c.sunAureoleWidthDeg * Math.PI) / 180).toExponential()};

const float CIRRUS_ALT = ${c.cirrus.altitudeM.toFixed(1)};
const float CIRRUS_INV = ${(1 / c.cirrus.scaleM).toExponential()};
const float CIRRUS_COVER = ${c.cirrus.coverage.toFixed(4)};
const float CIRRUS_OPACITY = ${c.cirrus.opacity.toFixed(4)};

const float CLOUD_EROSION = ${cl.erosion.toFixed(4)};
const float CLOUD_AO = ${cl.interiorOcclusion.toFixed(4)};
const float CLOUD_BASE = ${cl.baseM.toFixed(1)};
const float CLOUD_TOP = ${cl.topM.toFixed(1)};
const float CLOUD_SHAPE_INV = ${(1 / cl.shapeScaleM).toExponential()};
const float CLOUD_WEATHER_INV = ${(1 / cl.weatherScaleM).toExponential()};
const float CLOUD_COVERAGE = ${cl.coverage.toFixed(4)};
const float CLOUD_DENSITY = ${cl.density.toFixed(4)};
const float CLOUD_SIGMA = ${cl.extinction.toExponential()};
const float CLOUD_MAX_DIST = ${cl.maxMarchDistanceM.toFixed(1)};
const float CLOUD_AERIAL = ${(1 / cl.aerialFadeM).toExponential()};
const float CLOUD_LIGHT_STEP = ${cl.lightStepM.toFixed(2)};
#define CLOUD_STEPS ${cl.steps}
const float CLOUD_STEP_GROWTH = ${cl.stepGrowth.toFixed(4)};
#define CLOUD_LIGHT_STEPS ${cl.lightSteps}

float remap01(float v, float lo, float hi) {
  return clamp((v - lo) / max(hi - lo, 1e-5), 0.0, 1.0);
}

/**
 * Analytic 3D value noise, and the billowed fold of it.
 *
 * The erosion octaves are computed rather than sampled because the shape volume
 * physically cannot carry them: it is 48^3, so its highest-frequency channel is
 * two texels per cell and trilinear filtering turns that into grey. Asking a
 * texture for 40 m detail out of a 5.2 km tile was why every cloud boundary in
 * the sheet was a single ~100 px monotonic ramp with no structure at any scale.
 */
float hash13(vec3 p) {
  p = fract(p * 0.1031);
  p += dot(p, p.yzx + 33.33);
  return fract((p.x + p.y) * p.z);
}

float vnoise(vec3 p) {
  vec3 i = floor(p);
  vec3 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(mix(hash13(i), hash13(i + vec3(1, 0, 0)), f.x),
        mix(hash13(i + vec3(0, 1, 0)), hash13(i + vec3(1, 1, 0)), f.x), f.y),
    mix(mix(hash13(i + vec3(0, 0, 1)), hash13(i + vec3(1, 0, 1)), f.x),
        mix(hash13(i + vec3(0, 1, 1)), hash13(i + vec3(1, 1, 1)), f.x), f.y),
    f.z);
}

/** Creased noise. Plain value noise erodes to soft dents; the fold gives the
 *  cauliflower crease that reads as a real convective boundary. */
float crease(vec3 p) {
  return 1.0 - abs(vnoise(p) * 2.0 - 1.0);
}

/** Henyey-Greenstein phase. */
float hgPhase(float mu, float g) {
  float gg = g * g;
  return (1.0 - gg) / (12.566370614 * pow(max(1.0 + gg - 2.0 * g * mu, 1e-4), 1.5));
}

/**
 * How much cloud the weather map allows at this ground position. Two samples at
 * incommensurate scales, one of them rotated: the product has no visible period,
 * which matters because near the horizon a single tiled map lays a visible grid
 * across the whole sky.
 */
float cloudCoverage(vec2 xz) {
  // The +0.31/+0.62 lands the world origin — where the boat starts — inside a
  // populated part of the weather map rather than at its corner, which is a
  // hole often enough that the first thing a reviewer sees is an empty sky
  // overhead with clouds only in the far distance.
  vec2 p = xz + uCloudOffset;
  float broad = texture(uWeather, p * CLOUD_WEATHER_INV + vec2(0.31, 0.62)).r;
  vec2 rot = mat2(0.8, -0.6, 0.6, 0.8) * p;
  float fine = texture(uWeather, rot * (CLOUD_WEATHER_INV * 2.7) + vec2(0.41, 0.17)).r;
  return clamp(broad * (0.45 + fine * 1.05) * CLOUD_COVERAGE * 2.2 - 0.06, 0.0, 1.0);
}

/**
 * Cloud density at a point given in LOCAL coordinates (x/z metres, y = true
 * altitude above sea level, curvature already removed by the caller).
 * "detail" is the weight on the high-frequency erosion, 0..1. It is 0 for the
 * light march (the fine structure is invisible in a shadow) and, along the view
 * ray, it FADES WITH DISTANCE — a 40 m feature sampled at 400 m steps is pure
 * aliasing, and it lands on screen as salt-and-pepper along every cloud edge.
 * Losing detail with range is also what the eye expects.
 */
float cloudDensity(vec3 p, float h, float detail, out float outCov) {
  float cov = cloudCoverage(p.xz);
  outCov = cov;
  if (cov <= 0.002) return 0.0;

  vec3 sp = (p + vec3(uCloudOffset.x, 0.0, uCloudOffset.y)) * CLOUD_SHAPE_INV;
  vec4 s = texture(uShape, sp);
  float billow = s.g * 0.625 + s.b * 0.25 + s.a * 0.125;
  float base = remap01(s.r, billow * 0.72 - 0.16, 1.0);

  // Cumulus vertical profile: a flat, wind-sheared base and a rounded top.
  // Without this every cloud is a slab with hard horizontal cuts top and bottom.
  base *= smoothstep(0.0, 0.11, h) * smoothstep(1.0, 0.58, h);

  float d = remap01(base, 1.0 - cov, 1.0);
  // Gated on the isosurface: full-density interior samples are invisible behind
  // their own extinction, so eroding them costs 24 hashes for nothing. Only the
  // band where the silhouette is actually decided pays.
  if (detail > 0.01 && d > 0.002 && d < 0.94) {
    vec3 q = p + vec3(uCloudOffset.x, 0.0, uCloudOffset.y);
    // One texture octave for the ~700 m band the volume CAN resolve, then two
    // analytic octaves below it. 110 m and 42 m are the scales at which a real
    // cumulus stops being a mass and starts being lumps of cauliflower.
    vec3 hi = texture(uShape, q * (CLOUD_SHAPE_INV * 7.3)).gba;
    // 330 m / 110 m / 42 m. Three octaves rather than two because with only the
    // bottom two the silhouette gets ONE lump size and a whole cloud band reads
    // as repeating brain coral; the 330 m octave is what varies the scale of
    // the bites taken out of it.
    float e = (hi.x * 0.625 + hi.y * 0.25 + hi.z * 0.125) * 0.34
            + crease(q * 0.0030) * 0.30
            + crease(q * 0.0091) * 0.22
            + crease(q * 0.0238) * 0.14;
    // Wispy where the base shears off, billowed where the top is rising.
    e = mix(1.0 - e, e, smoothstep(0.12, 0.65, h));
    // Erode hard. A gentle erosion leaves cotton wool: it is this term, cutting
    // into the silhouette at a few hundred metres, that gives a cumulus its
    // sculpted cauliflower edge instead of a soft airbrushed blob.
    d = mix(d, remap01(d, e * CLOUD_EROSION, 1.0), detail);
  }
  return d * CLOUD_DENSITY;
}

/**
 * A high cirrus deck: one ray-sphere intersection and two texture fetches, no
 * march. Cheap because it has to be — the cumulus slab already costs 56 steps —
 * and it exists because a single flat cumulus layer geometrically CANNOT fill
 * the upper vault. Looking 60deg up you see three kilometres of a 900 m deck;
 * looking 5deg up you see forty. So every cloud crowds the horizon and the top
 * 60% of the sky is bare gradient, which no photograph of a fair-weather day
 * has. Cirrus at 6.5 km puts weather overhead for the price of a lookup.
 */
float cirrusDensity(vec2 xz) {
  // Drifts faster than the cumulus: the wind at 6 km is stronger, and the
  // parallax between the two decks is most of what sells the height difference.
  vec2 p = (xz + uCloudOffset * 1.8) * CIRRUS_INV;
  // Stretched hard across the drift: cirrus is drawn out into streaks by the
  // shear up there, and an isotropic blob at 6 km reads as smoke.
  vec2 s = vec2(p.x * 0.34, p.y);
  float broad = texture(uWeather, s * 0.85 + vec2(0.13, 0.57)).g;
  // The second octave is rotated as well as scaled: aligned octaves of a
  // stretched field stack into parallel bands, which reads as smoke, not sky.
  vec2 r = mat2(0.62, -0.78, 0.78, 0.62) * s;
  float fine = texture(uWeather, r * 2.6 + vec2(0.67, 0.23)).r;
  return clamp((broad * 0.8 + fine * 0.55 - 1.0 + CIRRUS_COVER) * 3.0, 0.0, 1.0);
}

/** Optical depth from p toward the sun; the self-shadowing term. */
float cloudLightDepth(vec3 p, vec3 sunDir) {
  float depth = 0.0;
  float t = 0.0;
  float stepLen = CLOUD_LIGHT_STEP;
  for (int i = 0; i < CLOUD_LIGHT_STEPS; i++) {
    vec3 q = p + sunDir * (t + stepLen * 0.5);
    float h = clamp((q.y - CLOUD_BASE) / (CLOUD_TOP - CLOUD_BASE), 0.0, 1.0);
    float ignoredCov;
    depth += cloudDensity(q, h, 0.0, ignoredCov) * stepLen;
    t += stepLen;
    // Geometric growth: the near samples decide the edge lighting, the far ones
    // only need to know whether there is a bank in the way.
    stepLen *= 1.9;
  }
  return depth;
}

/**
 * Returns (in-scattered colour, transmittance) for the cloud slab.
 *
 * skyBehind is the atmosphere's own radiance along THIS ray, and it is what
 * distant clouds dissolve into. Using a single averaged haze colour instead
 * (the obvious shortcut) paints the sunward horizon's brightness onto the
 * anti-solar horizon too, which shows up as a hard white band running the whole
 * way round the sky — a stripe no photograph has.
 */
vec4 marchClouds(vec3 ro, vec3 rd, vec3 sunDir, vec3 skyBehind) {
  // Below the horizon there is sea, not sky.
  if (atmRaySphere(ro, rd, ATM_PLANET_R).x > 0.0) return vec4(0.0, 0.0, 0.0, 1.0);

  float start = max(atmRaySphere(ro, rd, ATM_PLANET_R + CLOUD_BASE).y, 0.0);
  float end = max(atmRaySphere(ro, rd, ATM_PLANET_R + CLOUD_TOP).y, 0.0);
  if (end <= start) return vec4(0.0, 0.0, 0.0, 1.0);
  end = min(end, start + CLOUD_MAX_DIST);

  // GEOMETRIC step growth, not a uniform division of the slab.
  //
  // A uniform march spends the same step length near and far, and the slab
  // intersection is wildly view-dependent: overhead it is the ~2.3 km cloud
  // thickness, but near the horizon the ray runs the full CLOUD_MAX_DIST. At 64
  // uniform steps over 22 km that is ~340 m per sample — coarser than a cumulus
  // is wide, so every distant cloud collapsed onto step boundaries and the
  // horizon grew a picket fence of identical flat-topped columns. Raising the
  // step count fixes it only by brute force, and pays the cost overhead too
  // where the march was already dense enough.
  //
  // Growing the step geometrically puts the samples where the detail is: the
  // near field, which subtends most of the screen and carries the billows the
  // eye actually reads. The sum of the progression still spans the full slab,
  // so nothing is lost at range — the far samples just get the long steps they
  // can afford, and the Nyquist detail fade below already knows to drop the
  // erosion octaves as the step outgrows them.
  float span = end - start;
  float gN = pow(CLOUD_STEP_GROWTH, float(CLOUD_STEPS));
  // s0 * (g^N - 1)/(g - 1) == span. Guarded so a growth of exactly 1 (a uniform
  // march, useful for A/B) does not divide by zero.
  float stepLen = CLOUD_STEP_GROWTH > 1.0001
    ? span * (CLOUD_STEP_GROWTH - 1.0) / (gN - 1.0)
    : span / float(CLOUD_STEPS);
  // Dither the entry point. A fixed step start draws concentric rings around
  // the view axis — the classic raymarch tell, and instantly reads as CG.
  //
  // The offset comes from a void-and-cluster blue-noise tile (cloudNoise.ts),
  // fetched at texel granularity. Interleaved gradient noise, which was here,
  // breaks the rings just as well but is a REGULAR field: on the slow alpha
  // ramp of a cloud edge it resolves at 100% zoom into a crosshatch weave
  // across the whole sky. Blue noise has no such structure to find.
  float jitter = texelFetch(uBlueNoise, ivec2(gl_FragCoord.xy) & 63, 0).r;
  float t = start + stepLen * jitter;

  float mu = dot(rd, sunDir);
  // Two lobes: a forward one for the silvered edge when a cloud sits between
  // the eye and the sun, and a weak backward one so shadowed flanks keep some
  // shape instead of going flat.
  //
  // Scaled by 4pi so isotropic reads as exactly 1 (making uSunColor an honest
  // "how bright is a lit cloud"), then clamped. Unclamped, HG at g=0.82 peaks
  // near 60x and troughs at 0.02: the same cloud would go from blown white to
  // black across a few degrees of view angle, which is a raymarch artefact, not
  // a silver lining.
  float phase = clamp(
    mix(hgPhase(mu, 0.72), hgPhase(mu, -0.28), 0.4) * 12.566370614,
    0.55, 3.2
  );

  vec3 scattered = vec3(0.0);
  float transmittance = 1.0;

  for (int i = 0; i < CLOUD_STEPS; i++) {
    if (transmittance < 0.02) break;
    vec3 world = ro + rd * t;
    float alt = length(world) - ATM_PLANET_R;
    vec3 p = vec3(world.x, alt, world.z);
    float h = clamp((alt - CLOUD_BASE) / (CLOUD_TOP - CLOUD_BASE), 0.0, 1.0);

    float cov;
    // Nyquist, not taste: the erosion octaves must be gone before the step
    // length grows past their wavelength.
    float detail = clamp(1.0 - stepLen * (1.0 / 320.0), 0.0, 1.0);
    float density = cloudDensity(p, h, detail, cov);
    if (density > 0.002) {
      float ld = cloudLightDepth(p, sunDir);
      // Multi-scattering approximation: three exponentials with falling
      // extinction stand in for the light that bounces inside the cloud. Single
      // scattering alone makes thick cores solid black, which no photograph of
      // a cloud has ever shown.
      // Normalised so a fully lit sample returns exactly 1: the octave weights
      // redistribute where the light comes from, they must not manufacture more
      // of it than the sun sent.
      float energy = 0.0;
      float a = 1.0;
      float b = 1.0;
      for (int k = 0; k < 3; k++) {
        energy += a * exp(-ld * CLOUD_SIGMA * b);
        a *= 0.55;
        b *= 0.35;
      }
      energy /= 1.8525;
      // Powder: the dark rim a lit cloud shows where it is thin, because a thin
      // edge has too little medium to scatter much back at you. Pushed well
      // past the token amount it had — with the sun at 11deg the light march is
      // near-horizontal, so this is most of what separates a sunward face from
      // the flank beside it.
      float powder = 1.0 - exp(-density * stepLen * CLOUD_SIGMA * 3.0);

      // How buried this sample is under its own cloud. The sky's light arrives
      // overwhelmingly from above and around, so a sample a kilometre down
      // inside a bank sees almost none of it — this is the term that makes a
      // cumulus base flat and dark instead of the same value as its top. A
      // near-horizontal light march cannot find it: the shadow is vertical.
      float buried = exp(-(1.0 - h) * cov * CLOUD_AO);

      vec3 lum = uSunColor * energy * phase * mix(0.55, 1.0, powder)
               + mix(uAmbientLow, uAmbientHigh, h) * buried;

      float sampleT = exp(-density * CLOUD_SIGMA * stepLen);
      scattered += transmittance * lum * (1.0 - sampleT);
      transmittance *= sampleT;
    }
    t += stepLen;
    stepLen *= CLOUD_STEP_GROWTH;
  }

  // Aerial perspective on the cloud field itself. Distant banks lose contrast
  // into the air along their own line of sight, or they read as wallpaper
  // pasted behind the scene instead of weather 40 km away.
  float aer = 1.0 - exp(-start * CLOUD_AERIAL);
  scattered = mix(scattered, skyBehind * (1.0 - transmittance), aer * 0.9);
  transmittance = mix(transmittance, 1.0, aer * 0.55);
  return vec4(scattered, transmittance);
}

/**
 * The solar disc, and the aureole around it.
 *
 * The disc is drawn at the sun's real angular radius with a HARD limb: the
 * transition from photosphere to sky happens over a few arcseconds, so at any
 * sane field of view it is one pixel wide, and the smoothstep here is sized to
 * exactly that rather than to a comfortable-looking falloff. Limb darkening
 * (stronger in blue than red) is what stops the disc reading as a flat white
 * sticker — a real sun has a hot centre and a warm, softening rim — and the
 * radiance is far above anything else in frame so it clips through the
 * tonemapper and the bloom pass picks it out as a LENS artefact.
 *
 * The aureole is the forward-scattered halo around a low sun over water, and it
 * is deliberately directional and wide: ~15deg, falling off smoothly, with a
 * tight core on top. This is where the energy went when the atmosphere's
 * isotropic Mie lift was cut — the same light, put back where it belongs
 * instead of smeared evenly over the whole vault as a milky veil.
 */
vec3 sunDisc(vec3 rd, vec3 sunDir, vec3 transmit) {
  float ang = acos(clamp(dot(rd, sunDir), -1.0, 1.0));
  float r = ang / SUN_ANG_R;
  vec3 disc = vec3(0.0);
  if (r < 1.02) {
    float lm = sqrt(max(0.0, 1.0 - min(r, 1.0) * min(r, 1.0)));
    vec3 limb = pow(vec3(lm), vec3(0.30, 0.42, 0.58));
    disc = SUN_DISC_I * limb * (1.0 - smoothstep(0.994, 1.006, r));
  }
  float broad = exp(-ang / SUN_AUREOLE_W);
  float core = exp(-ang / (SUN_AUREOLE_W * 0.13));
  return (disc + SUN_AUREOLE_I * (broad + core * 5.0)) * transmit;
}

void main() {
  vec3 rd = normalize(vWorldPosition - cameraPosition);
  vec3 ro = vec3(0.0, ATM_PLANET_R + ATM_EYE_H, 0.0);

  // Below the waterline the dome is only ever seen where the sea plane runs
  // out, and what belongs there is the air at infinite distance — which IS the
  // horizon radiance on this bearing, the exact value the distance haze
  // converges to (aerialPerspective.ts bakes the same integral at y = 0). So
  // flatten the ray to the horizon rather than letting the integral run into
  // the planet, where the path truncates and the colour falls off a cliff. That
  // cliff, meeting a haze that had converged somewhere else entirely, is what
  // drew the hard cream stripe across every frame.
  vec3 rdAir = rd.y < 0.0 ? normalize(vec3(rd.x, 0.0, rd.z)) : rd;
  vec3 air = atmSkyRadiance(ro, rdAir, uSunDir);
  vec3 sunTransmit = atmSunTransmittance(ro, uSunDir);
  vec3 sky = air + sunDisc(rd, uSunDir, sunTransmit);

  // Cirrus first: it is above the cumulus, so it composites onto the sky before
  // the march, and the sun disc is correctly veiled by it.
  if (rd.y > 0.0) {
    float tc = (CIRRUS_ALT - ATM_EYE_H) / rd.y;
    vec3 hit = ro + rd * tc;
    float cd = cirrusDensity(vec2(hit.x, hit.z));
    if (cd > 0.0) {
      // Ice crystals scatter forward hard, so a cirrus veil between the eye and
      // a low sun is the brightest cloud in the sky; away from it, it is barely
      // more than a grey filter over the blue.
      float mu = dot(rd, uSunDir);
      // Mostly the sky it is sitting in, plus a forward-scattered lift. Cirrus
      // is a few hundred metres of sparse ice: it veils the blue, it does not
      // replace it, and a deck darker than the sky behind it reads as smoke.
      vec3 lit = air * 0.85 + uSunColor * (0.5 + 1.9 * hgPhase(mu, 0.62) * 12.566370614 * 0.08);
      float aer = exp(-tc * CLOUD_AERIAL * 0.6);
      float a = cd * CIRRUS_OPACITY * aer * smoothstep(0.0, 0.06, rd.y);
      sky = mix(sky, lit, a);
    }
  }

  vec4 clouds = marchClouds(ro, rd, uSunDir, air);
  vec3 color = sky * clouds.a + clouds.rgb;

  gl_FragColor = vec4(color, 1.0);
}
`
}

const toColor = (rgb: readonly [number, number, number]): Color =>
  new Color().setRGB(rgb[0], rgb[1], rgb[2])

export const createSkyDome = (): SkyDomeHandles => {
  const params = RENDER_PARAMS.sky
  const [sx, sy, sz] = sunDirection(params.sunElevationDeg, params.sunAzimuthDeg)
  const sun = new Vector3(sx, sy, sz)

  // Every derived colour is the SAME integral the dome shader runs, evaluated on
  // the CPU at four directions. That is what keeps the fog, the key light and
  // the cloud ambient from drifting away from the sky they are supposed to
  // belong to — there is no second palette anywhere in this layer.
  const horizonToward = new Vector3(sx, 0.03, sz).normalize()
  const zenith = skyRadiance([0, 1, 0], [sx, sy, sz])
  const towardSun = skyRadiance([horizonToward.x, horizonToward.y, horizonToward.z], [sx, sy, sz])
  const awaySun = skyRadiance([-horizonToward.x, horizonToward.y, -horizonToward.z], [sx, sy, sz])
  const transmit = sunTransmittance([sx, sy, sz])

  const zenithColor = toColor(zenith)
  const sunHazeColor = toColor(towardSun)
  const awayHazeColor = toColor(awaySun)
  const sunlightColor = toColor([
    transmit[0] * params.sunlightScale,
    transmit[1] * params.sunlightScale,
    transmit[2] * params.sunlightScale,
  ])

  const shape = createCloudShapeTexture()
  const weather = createWeatherTexture()
  const blueNoise = createBlueNoiseTexture()

  // The cloud ambient is the sky itself. A cloud's underside sees the whole
  // horizon ring, and at this hour a slice of that ring is the blazing sunward
  // side — which is why the bases of real golden-hour cumulus are warm grey and
  // not the cold slate a naive "ambient = anti-solar sky" gives you. Weighted
  // mostly to the cool side because most of the ring IS the cool side.
  const ambientLow = sunHazeColor
    .clone()
    .lerp(awayHazeColor, params.clouds.ambientWarmMix)
    .multiplyScalar(params.clouds.ambientLowScale)
  const ambientHigh = toColor(zenith).multiplyScalar(params.clouds.ambientHighScale)

  const material = new ShaderMaterial({
    name: 'SkyDome',
    uniforms: {
      uSunDir: { value: sun.clone() },
      uSunColor: { value: toColor(transmit).multiplyScalar(params.clouds.sunlightScale) },
      uAmbientLow: { value: ambientLow },
      uAmbientHigh: { value: ambientHigh },
      uCloudOffset: { value: new Vector2(0, 0) },
      uShape: { value: shape },
      uWeather: { value: weather },
      uBlueNoise: { value: blueNoise },
    },
    vertexShader,
    fragmentShader: buildFragmentShader(),
    side: BackSide,
    depthWrite: false,
    // The dome is the background: it must not be tinted by the very haze it
    // defines, or the horizon would be fogged twice.
    fog: false,
  })

  const geometry = new BoxGeometry(1, 1, 1)
  const mesh = new Mesh(geometry, material)
  mesh.scale.setScalar(DOME_SCALE)
  mesh.name = 'skyDome'
  // Draw the sky LAST among opaques. It sits at the far plane, so every pixel
  // the sea or the boat already covered fails the depth test and never runs the
  // cloud march — which is most of the lower half of a sailing frame. Sorting by
  // distance would not reliably do this: the dome is centred on the camera, so
  // three's front-to-back sort sees it at distance zero.
  mesh.renderOrder = 1000
  mesh.frustumCulled = false

  // Cloud drift. Direction comes from the sim's wind convention (frameAdapter:
  // wind FROM north blows toward three's +Z), so the sky moves with the same
  // breeze the boat is sailing in rather than in some unrelated direction.
  const driftFrom = (params.clouds.driftFromDeg * Math.PI) / 180
  const driftX = -Math.sin(driftFrom) * params.clouds.driftSpeedMs
  const driftZ = Math.cos(driftFrom) * params.clouds.driftSpeedMs
  const offset = material.uniforms.uCloudOffset.value as Vector2

  return {
    mesh,
    sun,
    zenithColor,
    sunHazeColor,
    awayHazeColor,
    sunlightColor,
    update(dt) {
      // The offset is subtracted inside the shader's sample position, so
      // advancing it moves the cloud field downwind.
      offset.x -= driftX * dt
      offset.y -= driftZ * dt
    },
    dispose() {
      geometry.dispose()
      material.dispose()
      shape.dispose()
      weather.dispose()
      blueNoise.dispose()
    },
  }
}
