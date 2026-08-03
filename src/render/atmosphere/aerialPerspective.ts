import { Color, ShaderChunk } from 'three'
import { RENDER_PARAMS } from '../renderParams'
import { skyRadiance, sunDirection } from './atmosphereModel'

/**
 * Directional distance haze — the thing that actually sells scale on open water.
 *
 * Three's built-in fog blends everything toward ONE colour. Air does not work
 * like that: looking into the sun the haze is a hot, bright gold that swallows
 * the horizon, and 180deg away it is a cool grey-blue. A uniform fog colour has
 * to be a compromise between those two, and the compromise reads as a flat grey
 * card pasted over the distance — the single most common tell in a CG seascape.
 *
 * So this module replaces three's fog shader chunks globally with a version that
 * evaluates the haze colour per fragment from the view direction.
 *
 * That colour is a LOOKUP, not a fit. `skyRadiance` — the same integral the dome
 * runs — is evaluated at the horizon at `AZIMUTH_SAMPLES` compass bearings and
 * baked into the chunk as a constant table; the shader interpolates it on the
 * fragment's own bearing. The obvious cheaper thing (two endpoint colours and a
 * smoothstep on the angle to the sun) is what this replaces, and it was the
 * cause of the horizon band: a smoothstep from the anti-solar colour to the
 * sunward one over 70deg of arc paints ~90% of the sunward horizon's radiance
 * across a direction 48deg off the sun, where the true sky is five times dimmer.
 * The distant sea therefore converged on a colour the sky never took, and the
 * two met at the waterline as a hard cream stripe. A table cannot disagree with
 * the sky, because it IS the sky.
 *
 * Why a global chunk patch rather than per-material uniforms: fog has to reach
 * every material in the scene — the boat's standard materials, the islands, and
 * the sea's own shader — including materials this module never sees, created by
 * other parts of the render layer. Patching the chunk reaches all of them, and
 * the constants are baked into the GLSL source at patch time so no uniform
 * plumbing is required at any call site. The cost of that choice is that the
 * haze is fixed at patch time; when time-of-day becomes dynamic this becomes a
 * uniform block and `applyAerialPerspective` is called again.
 *
 * Idempotent: calling it twice re-derives the same source rather than nesting.
 */

/**
 * Compass bearings in the baked horizon table. 64 is 5.6deg of arc, which
 * resolves everything in the horizon's angular structure except the last few
 * degrees around the sun — and those are handled by the analytic aureole below,
 * where they belong.
 */
const AZIMUTH_SAMPLES = 64

/** Guards against re-patching an already-patched chunk on a StrictMode remount. */
let installed = false

/** Stock chunk sources, kept so tests and teardown can restore three's defaults. */
const STOCK: Record<string, string> = {}

export interface AerialPerspectiveColors {
  /** Horizon radiance toward the sun (HDR linear). */
  readonly towardSun: Color
  /** Horizon radiance away from the sun (HDR linear). */
  readonly awayFromSun: Color
}

/**
 * Patch three's fog chunks in place. Safe to call once per process; later calls
 * recompute from the current params, which is what a live re-tune wants.
 *
 * Materials compiled BEFORE this runs keep the stock fog, so it must be called
 * before the scene is built.
 */
export const applyAerialPerspective = (): AerialPerspectiveColors => {
  const params = RENDER_PARAMS.sky
  const fog = RENDER_PARAMS.fog
  const sun = sunDirection(params.sunElevationDeg, params.sunAzimuthDeg)

  // The table. Sampled at EXACTLY the horizon (y = 0), because that is where a
  // fully-hazed fragment sits: the far sea, the base of a distant island, the
  // waterline of anything on it. A horizontal ray from eye height is tangent to
  // the planet and never hits it, so the integral is the full atmospheric path
  // with nothing truncated — the same value the dome resolves as its ray flattens
  // to y = 0. Matching there is the whole job; if these two disagree by so much
  // as a stop, the disagreement draws a line across the frame.
  const table: [number, number, number][] = []
  for (let i = 0; i < AZIMUTH_SAMPLES; i++) {
    const az = (i / AZIMUTH_SAMPLES) * Math.PI * 2
    table.push(skyRadiance([Math.sin(az), 0, -Math.cos(az)], sun))
  }

  const len = Math.hypot(sun[0], sun[2]) || 1
  const hx = sun[0] / len
  const hz = sun[2] / len
  const towardSun = skyRadiance([hx, 0, hz], sun)
  const awayFromSun = skyRadiance([-hx, 0, -hz], sun)

  const warm = new Color().setRGB(towardSun[0], towardSun[1], towardSun[2])
  const cool = new Color().setRGB(awayFromSun[0], awayFromSun[1], awayFromSun[2])

  if (!installed) {
    installed = true
    // Stash the stock sources so a re-patch never compounds.
    STOCK.pars_vertex = ShaderChunk.fog_pars_vertex
    STOCK.vertex = ShaderChunk.fog_vertex
    STOCK.pars_fragment = ShaderChunk.fog_pars_fragment
    STOCK.fragment = ShaderChunk.fog_fragment
  }

  // The world-space view direction is not available in the stock fog varyings,
  // so carry it ourselves. `mvPosition` is the fragment in view space (camera at
  // the origin); multiplying a vector by the view matrix from the RIGHT applies
  // its transpose, which for the orthonormal rotation part is its inverse — so
  // this is the view-space vector rotated back into world space, without needing
  // an inverse matrix or the `worldpos_vertex` chunk (which is only included
  // when a material happens to use env maps or shadows).
  ShaderChunk.fog_pars_vertex = /* glsl */ `
#ifdef USE_FOG
  varying float vFogDepth;
  varying vec3 vFogWorldDir;
#endif
`

  ShaderChunk.fog_vertex = /* glsl */ `
#ifdef USE_FOG
  vFogDepth = - mvPosition.z;
  vFogWorldDir = mvPosition.xyz * mat3(viewMatrix);
#endif
`

  ShaderChunk.fog_pars_fragment = /* glsl */ `
#ifdef USE_FOG

  uniform vec3 fogColor;
  varying float vFogDepth;
  varying vec3 vFogWorldDir;

  #ifdef FOG_EXP2
    uniform float fogDensity;
  #else
    uniform float fogNear;
    uniform float fogFar;
  #endif

  const vec3 AERIAL_SUN_DIR = vec3(${sun.map((v) => v.toFixed(6)).join(', ')});
  const float AERIAL_GLOW = ${fog.sunGlowStrength.toFixed(4)};
  const float AERIAL_GLOW_G = ${fog.sunGlowAnisotropy.toFixed(4)};
  const float AERIAL_LIFT = ${fog.upwardThinning.toFixed(4)};

  #define AERIAL_N ${AZIMUTH_SAMPLES}
  // The horizon, bearing by bearing, straight out of the scattering integral.
  const vec3 AERIAL_LUT[AERIAL_N] = vec3[AERIAL_N](
${table.map((c) => `    vec3(${c.map((v) => v.toFixed(5)).join(', ')})`).join(',\n')}
  );

  /**
   * Haze colour for a view direction: the baked horizon radiance on this
   * bearing, plus a tight forward-scatter lobe.
   *
   * The lobe is DIRECTIONAL and uses the full 3D angle to the sun, not the
   * bearing — it is the aureole, the few degrees where looking into a low sun
   * over water genuinely blows the horizon out, and it is the one part of the
   * angular structure a 5.6deg table cannot carry.
   */
  vec3 aerialHaze(vec3 dir) {
    float turn = fract(atan(dir.x, -dir.z) * 0.15915494 + 1.0) * float(AERIAL_N);
    int i0 = int(turn);
    vec3 base = mix(AERIAL_LUT[i0], AERIAL_LUT[(i0 + 1) % AERIAL_N], fract(turn));

    float mu = dot(dir, AERIAL_SUN_DIR);
    float gg = AERIAL_GLOW_G * AERIAL_GLOW_G;
    float hg = (1.0 - gg) / (12.566370614 * pow(max(1.0 + gg - 2.0 * AERIAL_GLOW_G * mu, 1e-4), 1.5));
    return base * (1.0 + hg * AERIAL_GLOW);
  }
#endif
`

  ShaderChunk.fog_fragment = /* glsl */ `
#ifdef USE_FOG

  #ifdef FOG_EXP2
    float fogFactor = 1.0 - exp( - fogDensity * fogDensity * vFogDepth * vFogDepth );
  #else
    float fogFactor = smoothstep( fogNear, fogFar, vFogDepth );
  #endif

  vec3 aerialDir = normalize(vFogWorldDir);
  // Haze is a ground-hugging layer: looking up through it there is simply less
  // of it, so a mast or an island top should stay clearer than its waterline.
  fogFactor *= exp(-max(aerialDir.y, 0.0) * AERIAL_LIFT);

  gl_FragColor.rgb = mix( gl_FragColor.rgb, aerialHaze(aerialDir), fogFactor );

#endif
`

  return { towardSun: warm, awayFromSun: cool }
}

/** Restore three's built-in fog chunks. Exists for tests, not for the app. */
export const resetAerialPerspective = (): void => {
  if (!installed) return
  ShaderChunk.fog_pars_vertex = STOCK.pars_vertex
  ShaderChunk.fog_vertex = STOCK.vertex
  ShaderChunk.fog_pars_fragment = STOCK.pars_fragment
  ShaderChunk.fog_fragment = STOCK.fragment
  installed = false
}
