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
 * evaluates the haze colour per fragment from the view direction. The colours it
 * interpolates between are not invented: they are `skyRadiance` sampled at the
 * horizon toward and away from the sun, the SAME integral the dome runs, so the
 * sea's haze and the sky above it are by construction the same air.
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

/** Guards against re-patching an already-patched chunk on a StrictMode remount. */
let installed = false

/** Stock chunk sources, kept so tests and teardown can restore three's defaults. */
const STOCK: Record<string, string> = {}

const glslVec3 = (c: Color): string =>
  `vec3(${c.r.toFixed(5)}, ${c.g.toFixed(5)}, ${c.b.toFixed(5)})`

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

  // Sample the horizon just above the waterline in both directions. Slightly
  // above zero rather than exactly at it: a ray at exactly y=0 grazes the planet
  // and the truncated integral goes dark.
  const horizY = 0.03
  const len = Math.hypot(sun[0], sun[2]) || 1
  const hx = sun[0] / len
  const hz = sun[2] / len
  const towardSun = skyRadiance([hx, horizY, hz], sun)
  const awayFromSun = skyRadiance([-hx, horizY, -hz], sun)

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
  const vec3 AERIAL_WARM = ${glslVec3(warm)};
  const vec3 AERIAL_COOL = ${glslVec3(cool)};
  const float AERIAL_GLOW = ${fog.sunGlowStrength.toFixed(4)};
  const float AERIAL_GLOW_G = ${fog.sunGlowAnisotropy.toFixed(4)};
  const float AERIAL_LIFT = ${fog.upwardThinning.toFixed(4)};

  /**
   * Haze colour for a view direction: a broad warm/cool split plus a tight
   * forward-scatter lobe so the few degrees around the sun genuinely blow out
   * the horizon the way they do over water at low sun.
   */
  vec3 aerialHaze(vec3 dir) {
    float mu = dot(dir, AERIAL_SUN_DIR);
    float warmth = smoothstep(-0.35, 0.85, mu);
    vec3 base = mix(AERIAL_COOL, AERIAL_WARM, warmth);
    float gg = AERIAL_GLOW_G * AERIAL_GLOW_G;
    float hg = (1.0 - gg) / (12.566370614 * pow(max(1.0 + gg - 2.0 * AERIAL_GLOW_G * mu, 1e-4), 1.5));
    return base + AERIAL_WARM * hg * AERIAL_GLOW;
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
