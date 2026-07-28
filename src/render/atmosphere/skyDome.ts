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
import { createCloudShapeTexture, createWeatherTexture } from './cloudNoise'

/**
 * The sky: one dome, one draw call, three things happening in it.
 *
 * 1. The analytic atmosphere (atmosphereModel.ts) gives the gradient, the
 *    horizon desaturation, and the warm band around the sun for free — they are
 *    consequences of the scattering integral rather than a hand-painted ramp.
 * 2. A real sun disc with limb darkening and an aureole, attenuated by the same
 *    extinction the sky uses, so a low sun is red because it is *behind more
 *    air*, not because someone typed an orange.
 * 3. A raymarched cloud layer, composited in the same shader.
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

varying vec3 vWorldPosition;

const float SUN_ANG_R = ${((c.sunAngularRadiusDeg * Math.PI) / 180).toExponential()};
const float SUN_DISC_I = ${c.sunDiscIntensity.toFixed(3)};
const float SUN_AUREOLE_I = ${c.sunAureoleIntensity.toFixed(4)};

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
#define CLOUD_LIGHT_STEPS ${cl.lightSteps}

float remap01(float v, float lo, float hi) {
  return clamp((v - lo) / max(hi - lo, 1e-5), 0.0, 1.0);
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
 * "detail" is off for the light march, where the fine erosion is invisible and
 * costs a texture fetch per sample.
 */
float cloudDensity(vec3 p, float h, bool detail) {
  float cov = cloudCoverage(p.xz);
  if (cov <= 0.002) return 0.0;

  vec3 sp = (p + vec3(uCloudOffset.x, 0.0, uCloudOffset.y)) * CLOUD_SHAPE_INV;
  vec4 s = texture(uShape, sp);
  float billow = s.g * 0.625 + s.b * 0.25 + s.a * 0.125;
  float base = remap01(s.r, billow * 0.72 - 0.16, 1.0);

  // Cumulus vertical profile: a flat, wind-sheared base and a rounded top.
  // Without this every cloud is a slab with hard horizontal cuts top and bottom.
  base *= smoothstep(0.0, 0.14, h) * smoothstep(0.98, 0.36, h);

  float d = remap01(base, 1.0 - cov, 1.0);
  if (detail && d > 0.0) {
    vec3 hp = (p + vec3(uCloudOffset.x, 0.0, uCloudOffset.y)) * (CLOUD_SHAPE_INV * 7.3);
    vec3 hi = texture(uShape, hp).gba;
    float e = hi.x * 0.625 + hi.y * 0.25 + hi.z * 0.125;
    // Wispy where the base shears off, billowed where the top is rising.
    e = mix(1.0 - e, e, smoothstep(0.12, 0.65, h));
    // Erode hard. A gentle erosion leaves cotton wool: it is this term, cutting
    // into the silhouette at a few hundred metres, that gives a cumulus its
    // sculpted cauliflower edge instead of a soft airbrushed blob.
    d = remap01(d, e * 0.55, 1.0);
  }
  return d * CLOUD_DENSITY;
}

/** Optical depth from p toward the sun; the self-shadowing term. */
float cloudLightDepth(vec3 p, vec3 sunDir) {
  float depth = 0.0;
  float t = 0.0;
  float stepLen = CLOUD_LIGHT_STEP;
  for (int i = 0; i < CLOUD_LIGHT_STEPS; i++) {
    vec3 q = p + sunDir * (t + stepLen * 0.5);
    float h = clamp((q.y - CLOUD_BASE) / (CLOUD_TOP - CLOUD_BASE), 0.0, 1.0);
    depth += cloudDensity(q, h, false) * stepLen;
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

  float stepLen = (end - start) / float(CLOUD_STEPS);
  // Dither the entry point. A fixed step start draws concentric rings around
  // the view axis — the classic raymarch tell, and instantly reads as CG.
  //
  // Interleaved gradient noise rather than the usual sin-hash: both break the
  // rings, but the sin-hash is white noise and shows as salt-and-pepper on
  // every cloud edge, while this distributes neighbouring samples evenly and
  // reads as fine film grain, which FXAA then all but removes.
  float jitter = fract(52.9829189 *
    fract(0.06711056 * gl_FragCoord.x + 0.00583715 * gl_FragCoord.y));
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

    float density = cloudDensity(p, h, true);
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
      float powder = 1.0 - exp(-density * stepLen * CLOUD_SIGMA * 2.0);
      vec3 lum = uSunColor * energy * phase * mix(0.7, 1.0, powder)
               + mix(uAmbientLow, uAmbientHigh, h);

      float sampleT = exp(-density * CLOUD_SIGMA * stepLen);
      scattered += transmittance * lum * (1.0 - sampleT);
      transmittance *= sampleT;
    }
    t += stepLen;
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
 * The solar disc. Limb darkening (stronger in blue than red) is what stops it
 * reading as a flat white sticker: a real sun has a hot centre and a warm,
 * softening rim.
 */
vec3 sunDisc(vec3 rd, vec3 sunDir, vec3 transmit) {
  float ang = acos(clamp(dot(rd, sunDir), -1.0, 1.0));
  float r = ang / SUN_ANG_R;
  vec3 disc = vec3(0.0);
  if (r < 1.05) {
    float lm = sqrt(max(0.0, 1.0 - min(r, 1.0) * min(r, 1.0)));
    vec3 limb = pow(vec3(lm), vec3(0.30, 0.42, 0.58));
    disc = SUN_DISC_I * limb * (1.0 - smoothstep(0.97, 1.02, r));
  }
  // The aureole: the bright bloom of forward-scattered light that surrounds a
  // low sun over water. The Mie term carries most of it; this adds the last,
  // tightest part the 12-step integral cannot resolve.
  float aureole = exp(-ang * 26.0) * 0.9 + exp(-ang * 6.0) * 0.09;
  return (disc + SUN_AUREOLE_I * aureole) * transmit;
}

void main() {
  vec3 rd = normalize(vWorldPosition - cameraPosition);
  vec3 ro = vec3(0.0, ATM_PLANET_R + ATM_EYE_H, 0.0);

  vec3 air = atmSkyRadiance(ro, rd, uSunDir);
  vec3 sky = air + sunDisc(rd, uSunDir, atmSunTransmittance(ro, uSunDir));

  vec4 clouds = marchClouds(ro, rd, uSunDir, air);
  vec3 color = sky * clouds.a + clouds.rgb;

  // Insurance at the waterline: the sea plane ends a few km out and the dome
  // shows through beneath it for a sliver. Fold that sliver into the air along
  // this same ray so it can never read as a band of a different colour.
  color = mix(color, air, smoothstep(0.0, -0.03, rd.y));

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
    },
  }
}
