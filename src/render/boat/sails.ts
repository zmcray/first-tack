import {
  BufferAttribute,
  BufferGeometry,
  Color,
  DoubleSide,
  Mesh,
  MeshPhysicalMaterial,
  Vector3,
} from 'three'
import type { IUniform, WebGLProgramParametersWithUniforms } from 'three'
import { RENDER_PARAMS } from '../renderParams'
import { buildSailclothMaps, type SailclothMaps } from './textures/sailcloth'
import { FLAT_SAIL, type SailHandle, type SailShape } from './sailShape'

/**
 * Sailcloth.
 *
 * A sail is the one part of a yacht that is never the same shape twice, so it
 * is the one part that cannot be modelled as static geometry. Everything that
 * makes cloth read as cloth — camber, draft position, twist, flutter — is
 * evaluated per-vertex on the GPU from a handful of uniforms the sim drives:
 *
 *   luff (tack->head)          the fixed leading edge, on the mast/forestay
 *   leech (clew->head)         the free trailing edge, bowed out by the roach
 *   chord(s) = leech(s)-luff(s)   the horizontal slice at height s
 *
 * At height s the chord is rotated to leeward about the (vertical) luff by
 * `twist * s^p` — that is literally what twist IS, and it is the single cue
 * that separates a sail from a folded triangle. The cambered surface then
 * bellies off that rotated chord by a skewed sine whose peak sits at the draft
 * position, scaled by the local chord length so draft stays a constant PERCENT
 * of chord the way a real sail's does (and so it vanishes on its own at the
 * head, where the chord goes to nothing).
 *
 * Normals are taken analytically from the same function by finite difference,
 * which is why the surface can deform arbitrarily and still light correctly.
 *
 * The single biggest reason the old sails looked faceted was not tessellation:
 * it was that the geometry was non-indexed, so computeVertexNormals gave every
 * triangle its own flat normal. This grid is indexed and shares vertices.
 */

const P = RENDER_PARAMS.palette
const B = RENDER_PARAMS.boat

/** Grid resolution across the chord and up the luff. */
const CHORD_SEGMENTS = 40
const LUFF_SEGMENTS = 56

/** The cloth maps are identical for every sail (they are drawn in the sail's own
 *  parameter space, so one set fits a main and a genoa alike) and cost real time
 *  to generate, so they are built once and shared. */
let sharedMaps: SailclothMaps | null = null
const clothMaps = (): SailclothMaps => (sharedMaps ??= buildSailclothMaps())

export interface SailSpec {
  /** Tack: foot of the luff, in the sail's own local frame. */
  readonly tack: Vector3
  /** Head: the apex. */
  readonly head: Vector3
  /** Clew: foot of the leech. */
  readonly clew: Vector3
  /**
   * Roach: how far the leech bows aft past the straight clew->head line (m).
   * A battened mainsail carries a lot; a genoa is nearly straight.
   */
  readonly roach: number
  /** Foot round: how far the foot bellies below the straight tack->clew line (m). */
  readonly footRound: number
  /** Maximum draft as a fraction of chord at full power (~0.11-0.15 is real). */
  readonly maxCamber: number
}

/**
 * The parameter grid. `position` holds the flat design shape purely so the
 * bounding sphere three computes for frustum culling is roughly right; the
 * vertex shader overwrites it. `uv` is (chordFraction, heightFraction), which is
 * also the space the cloth textures are drawn in, so a seam at uv.y = k lands on
 * the same physical panel line on any sail.
 */
const sailGeometry = (spec: SailSpec): BufferGeometry => {
  const cols = CHORD_SEGMENTS + 1
  const rows = LUFF_SEGMENTS + 1
  const positions = new Float32Array(cols * rows * 3)
  const uvs = new Float32Array(cols * rows * 2)
  const luffVec = new Vector3().subVectors(spec.head, spec.tack)
  const leechVec = new Vector3().subVectors(spec.head, spec.clew)

  const luffPt = new Vector3()
  const leechPt = new Vector3()
  for (let i = 0; i < rows; i++) {
    const s = i / LUFF_SEGMENTS
    luffPt.copy(spec.tack).addScaledVector(luffVec, s)
    leechPt.copy(spec.clew).addScaledVector(leechVec, s)
    for (let j = 0; j < cols; j++) {
      const c = j / CHORD_SEGMENTS
      const k = (i * cols + j) * 3
      positions[k] = luffPt.x + (leechPt.x - luffPt.x) * c
      positions[k + 1] = luffPt.y + (leechPt.y - luffPt.y) * c
      positions[k + 2] = luffPt.z + (leechPt.z - luffPt.z) * c
      const u = (i * cols + j) * 2
      uvs[u] = c
      uvs[u + 1] = s
    }
  }

  // Indexed, so adjacent quads share vertices and the surface shades smooth.
  const indices = new Uint32Array(CHORD_SEGMENTS * LUFF_SEGMENTS * 6)
  let n = 0
  for (let i = 0; i < LUFF_SEGMENTS; i++) {
    for (let j = 0; j < CHORD_SEGMENTS; j++) {
      const a = i * cols + j
      const b = a + 1
      const d = a + cols
      const e = d + 1
      indices[n++] = a
      indices[n++] = d
      indices[n++] = b
      indices[n++] = b
      indices[n++] = d
      indices[n++] = e
    }
  }

  const geo = new BufferGeometry()
  geo.setAttribute('position', new BufferAttribute(positions, 3))
  geo.setAttribute('uv', new BufferAttribute(uvs, 2))
  geo.setIndex(new BufferAttribute(indices, 1))
  geo.computeVertexNormals()
  // The shader pushes the belly a long way off the design surface; without a
  // padded bound the sail pops out of existence at the edge of frame.
  geo.computeBoundingSphere()
  if (geo.boundingSphere) geo.boundingSphere.radius *= 1.35
  return geo
}

/**
 * The surface function, shared by the position and the normal so they can never
 * disagree. `p` is (chordFraction, heightFraction).
 */
const SURFACE_GLSL = /* glsl */ `
uniform vec3 uTack;
uniform vec3 uHead;
uniform vec3 uClew;
uniform float uRoach;
uniform float uFootRound;
uniform float uCamber;      // signed: + bellies to +X, - to -X
uniform float uDraftExp;    // shapes where along the chord the belly peaks
uniform float uTwist;       // signed radians the head falls off by
uniform float uFlutter;
uniform float uLeechFlutter;
uniform float uTime;
varying vec2 vSailParam;

vec3 ftSailSurface( vec2 p ) {
  float c = p.x;            // 0 luff -> 1 leech
  float s = p.y;            // 0 foot -> 1 head

  vec3 luff = mix( uTack, uHead, s );
  vec3 leechBase = mix( uClew, uHead, s );

  // Roach: bow the leech aft along the foot direction, peaking in the upper
  // third and vanishing at clew and head, the way battens hold a real leech out
  // past the straight line.
  vec3 footDir = normalize( uClew - uTack + vec3( 1e-6 ) );
  float roach = uRoach * sin( 3.14159265 * s ) * ( 0.6 + 0.4 * s );
  vec3 leech = leechBase + footDir * roach;

  vec3 chord = leech - luff;
  float chordLen = length( chord );

  // Twist. The luff is (near enough) vertical, so rotating each chord about +Y
  // by an angle that grows with height IS twist. The exponent keeps the lower
  // third of the sail close to the boom angle and lets the top open up, which is
  // how a vang-tensioned main actually stands.
  float a = uTwist * pow( s, 1.35 );
  float ca = cos( a );
  float sa = sin( a );
  vec3 tw = vec3( chord.x * ca + chord.z * sa, chord.y, chord.z * ca - chord.x * sa );

  vec3 base = luff + tw * c;

  // Foot round: the loose foot hangs below the straight tack->clew line.
  base.y -= uFootRound * sin( 3.14159265 * c ) * ( 1.0 - s ) * ( 1.0 - s );

  // Leeward normal of this chord, in the horizontal plane.
  vec3 n = normalize( cross( vec3( 0.0, 1.0, 0.0 ), tw + vec3( 0.0, 0.0, 1e-6 ) ) );

  // Draft: a sine skewed by uDraftExp so its peak lands on the draft position,
  // times the local chord length so the belly stays a constant fraction of chord.
  float draft = sin( 3.14159265 * pow( clamp( c, 0.0, 1.0 ), uDraftExp ) );
  float belly = uCamber * draft * chordLen * ( 1.0 - 0.22 * s );

  // Flogging: two incommensurate travelling waves whose amplitude grows from
  // zero at the luff (which is attached to the spar and cannot move) toward the
  // free leech. Nothing repeats on a readable period, so it shakes rather than
  // pumps.
  float shake = 0.0;
  if ( uFlutter > 0.0 ) {
    float amp = uFlutter * chordLen * pow( c, 1.6 );
    shake = amp * ( 0.62 * sin( 6.2831 * ( c * 1.7 + s * 0.9 ) - uTime * 9.1 )
                  + 0.38 * sin( 6.2831 * ( c * 2.9 - s * 1.5 ) - uTime * 13.7 ) );
  }
  // Leech flutter: a fast, shallow ripple in the last few percent of the chord.
  // Present even on a drawing sail — a perfectly still leech is a dead giveaway.
  float leechEdge = smoothstep( 0.78, 1.0, c );
  shake += uLeechFlutter * chordLen * leechEdge
         * sin( 6.2831 * ( s * 2.6 ) - uTime * 5.3 );

  return base + n * ( belly + shake );
}
`

/**
 * Analytic normals by finite difference on the surface function. Stepping
 * backward near the trailing edges avoids sampling outside the parameter domain,
 * where the roach and flutter terms are no longer meaningful.
 */
const VERTEX_GLSL = /* glsl */ `
  vSailParam = uv;
  vec3 ftP = ftSailSurface( uv );
  float e = 0.008;
  float ec = uv.x < 0.99 ? e : -e;
  float es = uv.y < 0.99 ? e : -e;
  vec3 dC = ( ftSailSurface( vec2( uv.x + ec, uv.y ) ) - ftP ) / ec;
  vec3 dS = ( ftSailSurface( vec2( uv.x, uv.y + es ) ) - ftP ) / es;
  vec3 ftN = cross( dS, dC );
  // The head is a single point: both tangents collapse there and the cross
  // product is noise. Fall back to the chord normal rather than a NaN.
  objectNormal = length( ftN ) > 1e-8 ? normalize( ftN ) : vec3( sign( uCamber ), 0.0, 0.0 );
`

/**
 * Backlit translucency — the effect that does more for a sail than anything
 * else. Real sailcloth transmits a large fraction of the light that hits its far
 * face, so a sail with the sun behind it glows, and every place the cloth is
 * doubled (panel seams, corner patches, batten pockets) shows through as a
 * darker line. That density is baked into the alpha channel of the cloth map.
 *
 * This is deliberately NOT MeshPhysicalMaterial's `transmission`, which is a
 * screen-space refraction pass built for glass: it would refract the scene
 * behind the sail rather than scatter a light source through it, and it costs a
 * full extra render target. What a sail needs is diffuse transmission from the
 * light sources, which is exactly the term below.
 */
const FRAGMENT_GLSL = /* glsl */ `
  #if ( NUM_DIR_LIGHTS > 0 )
  {
    float density = texture2D( uClothMap, vSailParam ).a;
    vec3 through = vec3( 0.0 );
    for ( int i = 0; i < NUM_DIR_LIGHTS; i ++ ) {
      // directionalLights[i].direction points from the surface toward the light,
      // in the same view space the shaded normal lives in. Flipping it asks "how
      // square-on is the light to the face we cannot see" — i.e. how backlit.
      float back = max( 0.0, dot( -normal, directionalLights[ i ].direction ) );
      through += directionalLights[ i ].color * pow( back, uTransmitSharpness );
    }
    reflectedLight.indirectDiffuse += through * uTransmit * density * uTransmitTint * diffuseColor.rgb;
  }
  #endif
`

interface SailUniforms {
  readonly [name: string]: IUniform
}

const sailMaterial = (spec: SailSpec): { material: MeshPhysicalMaterial; uniforms: SailUniforms } => {
  const maps = clothMaps()
  const uniforms: SailUniforms = {
    uTack: { value: spec.tack.clone() },
    uHead: { value: spec.head.clone() },
    uClew: { value: spec.clew.clone() },
    uRoach: { value: spec.roach },
    uFootRound: { value: spec.footRound },
    uCamber: { value: 0 },
    uDraftExp: { value: 1 },
    uTwist: { value: 0 },
    uFlutter: { value: 0 },
    uLeechFlutter: { value: 0.004 },
    uTime: { value: 0 },
    uClothMap: { value: maps.normal },
    uTransmit: { value: B.sailTransmit },
    uTransmitSharpness: { value: B.sailTransmitSharpness },
    uTransmitTint: { value: new Color(P.sailGlow) },
  }

  const material = new MeshPhysicalMaterial({
    color: new Color(P.sailcloth),
    map: maps.albedo,
    normalMap: maps.normal,
    roughness: 0.74,
    metalness: 0,
    // Woven cloth scatters a soft, wide, slightly warm highlight rather than the
    // tight specular lobe of a smooth dielectric — that is what `sheen` models,
    // and without it Dacron reads as painted plastic.
    sheen: 0.55,
    sheenRoughness: 0.85,
    sheenColor: new Color(0xfff3e2),
    envMapIntensity: B.sailEnvIntensity,
    side: DoubleSide,
  })
  material.normalScale.set(0.7, 0.7)

  material.onBeforeCompile = (shader: WebGLProgramParametersWithUniforms) => {
    Object.assign(shader.uniforms, uniforms)

    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${SURFACE_GLSL}\nvec3 ftPos;`)
      .replace(
        '#include <beginnormal_vertex>',
        `#include <beginnormal_vertex>\n${VERTEX_GLSL}\n  ftPos = ftP;`,
      )
      // begin_vertex runs after beginnormal_vertex, so ftPos is already solved.
      .replace('#include <begin_vertex>', '#include <begin_vertex>\n  transformed = ftPos;')

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
uniform sampler2D uClothMap;
uniform float uTransmit;
uniform float uTransmitSharpness;
uniform vec3 uTransmitTint;
varying vec2 vSailParam;`,
      )
      // aomap_fragment is the last thing to touch reflectedLight before the
      // diffuse and specular terms are summed into outgoingLight.
      .replace('#include <aomap_fragment>', `#include <aomap_fragment>\n${FRAGMENT_GLSL}`)
  }
  // Two sails with different corner uniforms must not share one compiled
  // program's uniform values; a distinct key forces a distinct program.
  material.customProgramCacheKey = () => `ft-sail-${spec.roach.toFixed(3)}-${spec.footRound.toFixed(3)}`

  return { material, uniforms }
}

/** A sail mesh plus the handle the renderer reshapes it through. */
export interface Sail {
  readonly mesh: Mesh
  readonly handle: SailHandle
}

/**
 * Clamp the draft position into the range a real sail can actually hold. Outside
 * roughly 20-70% of chord the exponent below produces a shape no cloth makes.
 */
const draftExponent = (draftPos: number): number => {
  const p = Math.min(Math.max(draftPos, 0.2), 0.7)
  // sin(pi * c^k) peaks where c^k = 0.5, i.e. at c = 0.5^(1/k). Solving for k
  // puts the maximum draft exactly on the requested chord fraction.
  return Math.log(0.5) / Math.log(p)
}

export const createSail = (name: string, spec: SailSpec): Sail => {
  const { material, uniforms } = sailMaterial(spec)
  const mesh = new Mesh(sailGeometry(spec), material)
  mesh.name = name

  let current: SailShape = FLAT_SAIL
  const handle: SailHandle = {
    get shape() {
      return current
    },
    setShape(shape) {
      current = shape
      uniforms.uCamber.value = shape.fill * spec.maxCamber
      uniforms.uDraftExp.value = draftExponent(shape.draftPos)
      // Twist always falls the head off to LEEWARD, so it follows the side the
      // belly is on. On a sail that has gone flat (fill ~ 0) the sign is
      // arbitrary but the magnitude is too, so it never shows.
      uniforms.uTwist.value = shape.twistRad * Math.sign(shape.fill || 1)
      uniforms.uFlutter.value = shape.flutter * 0.09
      // A drawing sail still has a live leech; a flogging one has a wild one.
      uniforms.uLeechFlutter.value = 0.004 + shape.flutter * 0.02
      uniforms.uTime.value = shape.time
    },
  }
  handle.setShape(FLAT_SAIL)

  return { mesh, handle }
}

/** Free the shared cloth maps. Called by the sloop's own disposer. */
export const disposeSharedSailMaps = (): void => {
  if (!sharedMaps) return
  sharedMaps.albedo.dispose()
  sharedMaps.normal.dispose()
  sharedMaps = null
}
