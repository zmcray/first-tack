import {
  BufferAttribute,
  BufferGeometry,
  Color,
  DoubleSide,
  Mesh,
  ShaderMaterial,
  Sphere,
  UniformsLib,
  UniformsUtils,
  Vector3,
} from 'three'
import type { IUniform, Texture } from 'three'
import { RENDER_PARAMS } from '../renderParams'
import { STATIONS, overhang } from '../boat/hullLines'
import { OCEAN_WAVE_FUNCTIONS_GLSL, OCEAN_WAVE_UNIFORMS_GLSL } from '../ocean/waveGLSL'
import { FOAM_GRAIN_GLSL } from './foamGLSL'

/**
 * The water the hull is pushing: bow wave, waterline froth and quarter wave, all
 * on one boat-anchored sheet.
 *
 * They are one mesh because they are one thing. A boat's bow wave does not stop
 * and hand over to a separate "waterline effect" — it rises off the stem, runs
 * aft along the topsides as a moving band of froth, and collapses into the
 * quarter wave at the transom. Built separately they would be three seams to
 * hide, three foams that do not quite match, and a boat that looks assembled
 * from decals. One continuous sheet whose shape varies along its length has none
 * of those problems and costs one draw call.
 *
 * Boat-anchored is right here, unlike the wake. A bow wave is a FORCED wave,
 * held in place by the hull making it: it turns with the boat and dies the
 * instant the boat stops. The free waves the hull sheds are the wake's job, and
 * those are world-anchored and left behind (`wakeRibbon`). Getting these two the
 * wrong way round is the classic failure — a wake that swings with the bow, or a
 * bow wave that trails astern in a turn.
 *
 * The entire shape is evaluated in the vertex program from four uniforms —
 * speed, heel, the hull's waterline height and the wash extent. Nothing is
 * rebuilt on the CPU, so a hull accelerating, heeling and heaving at once costs
 * four uniform writes and no geometry work at all.
 *
 *   s   0 at the stem, 1 at the after end of the run (aft of the transom)
 *   t   0 against the topsides, 1 at the outer edge of the wash
 */

/** Stations along the sheet, and columns across it. */
const WASH_STATIONS = 44
const WASH_COLUMNS = 8

/** Half-beam (m) the wash closes to abaft the transom, where the quarter waves
 *  from the two sides converge on the centreline. Not zero: they meet in a
 *  visibly disturbed patch, not at a point. */
const AFT_HALF_BEAM_M = 0.45

/**
 * WIDEST half-beam at a fore-and-aft position on the sheet.
 *
 * Column 2 (the knuckle, the hull's maximum beam) and NOT column 3 (the beam at
 * the waterline), which is what this used to read.
 *
 * The waterline beam is the intuitive choice — it is where the hull actually
 * meets the water — and it is wrong, because the topsides FLARE outboard of it.
 * At the stem the waterline half-beam is 0.13 m while the knuckle is 0.27 m, so
 * the first 140 mm of the sheet began INSIDE the hull and emerged through the
 * flare; at max beam the buried strip is 190 mm. The densest froth in the
 * shader therefore rendered as a band of white speckle painted along the
 * planking, following the hull's own curve from the bow aft.
 *
 * Starting at the widest section guarantees the sheet clears the hull at every
 * station, under any heel. It leaves a hand's breadth between the sheet and the
 * hull down at the waterline where the topsides tuck back in, but that gap is
 * over water lying against the hull and is covered by the inner fade in the
 * fragment program — which is a far better trade than foam on the paint.
 *
 * `overhang` is applied at y = 0 so the stem's rake is accounted for: the sheet
 * must start where the stem actually cuts the water, not where the un-sheared
 * station table says it does.
 */
export const washStation = (s: number, aftM: number): { z: number; halfBeam: number } => {
  const first = STATIONS[0]
  const last = STATIONS[STATIONS.length - 1]
  const stemZ = overhang(0, first[0])
  const sternZ = overhang(0, last[0])
  const z = stemZ + s * (sternZ + aftM - stemZ)

  if (z >= sternZ) {
    // Abaft the transom the sheet is no longer bounded by a hull; taper it in.
    const f = Math.min(1, (z - sternZ) / Math.max(aftM, 1e-3))
    return { z, halfBeam: last[2] + (AFT_HALF_BEAM_M - last[2]) * f }
  }
  for (let i = 0; i < STATIONS.length - 1; i++) {
    const a = STATIONS[i]
    const b = STATIONS[i + 1]
    const az = overhang(0, a[0])
    const bz = overhang(0, b[0])
    if (z >= az && z <= bz) {
      const f = (z - az) / Math.max(bz - az, 1e-6)
      return { z, halfBeam: a[2] + (b[2] - a[2]) * f }
    }
  }
  return { z, halfBeam: first[2] }
}

export interface HullWashInputs {
  /** The ocean material's wave uniforms, shared by reference (see wakeMaterial). */
  readonly waveUniforms: {
    readonly uWaves: IUniform
    readonly uWaveTime: IUniform
    readonly uCellSlope: IUniform
    readonly uCellFloor: IUniform
  }
  readonly foamMap: Texture
  readonly sunDirection: Vector3
}

export interface HullWashState {
  /** Speed through the water (m/s). Drives amplitude and outboard extent. */
  readonly speedMs: number
  /** Heel (rad, + = starboard rail down): buries the leeward bow. */
  readonly heelRad: number
  /** The hull's waterline height above y = 0 this frame (its heave). */
  readonly waterlineY: number
}

export interface HullWash {
  readonly mesh: Mesh
  /** Place the sheet on the boat and reshape it. Allocates nothing. */
  update(x: number, z: number, yawRad: number, state: HullWashState): void
  dispose(): void
}

const vertexShader = /* glsl */ `
${OCEAN_WAVE_UNIFORMS_GLSL}
uniform float uSpeedNorm;
uniform float uHeel;
uniform float uWaterlineY;
uniform float uCrestHeight;
uniform float uCrestOut;
uniform float uCrestPeak;
uniform float uWashWidth;
uniform float uHeelAsymmetry;
uniform float uLift;

/** (s along the hull, t outboard, side sign, waterline half-beam). */
attribute vec4 aWash;

varying vec3 vWorldPos;
varying vec4 vWash;
varying vec3 vSurfaceNormal;

#include <common>
#include <fog_pars_vertex>

${OCEAN_WAVE_FUNCTIONS_GLSL}

void main() {
  float s = aWash.x;
  float t = aWash.y;
  float sideSign = aWash.z;
  float halfBeam = aWash.w;

  // Heel buries one bow and lifts the other. Positive heel is starboard rail
  // down, so starboard (sideSign = +1) is the leeward, buried side. The bigger
  // wave off the buried bow is what makes a heeled boat look PRESSED rather than
  // posed, and it is asymmetric in amplitude AND in reach.
  float lee = clamp(0.5 + 0.5 * sideSign * uHeel * 7.0, 0.0, 1.0);
  float sideAmp = max(0.15, mix(
    1.0 - uHeelAsymmetry * abs(uHeel),
    1.0 + uHeelAsymmetry * abs(uHeel),
    lee
  ));

  // Crest amplitude along the hull. Peaks just abaft the stem, decays through
  // the parallel middle body, then lifts again at the quarter — that second lift
  // is the hull's own stern system, and leaving it out is why so many rendered
  // boats look like a bow wave stuck onto a motionless hull.
  float bowLobe = exp(-pow((s - uCrestPeak) / 0.17, 2.0));
  float quarterLobe = 0.5 * exp(-pow((s - 0.86) / 0.16, 2.0));
  float lobe = bowLobe + quarterLobe;

  // The crest line DIVERGES from the stem. This is the difference between a bow
  // wave and a white stripe painted parallel to the hull: the crest leaves the
  // stem almost touching it and walks outboard as it runs aft, which is why a
  // bow wave seen from ahead is a narrow V opening away from the boat. Holding
  // the crest at a fixed offset instead gives the flat delta of a decal.
  float tCrest = 0.05 + 0.66 * smoothstep(0.0, 0.45, s);
  float profile = exp(-pow((t - tCrest) / 0.24, 2.0));

  // Bow wave height goes as roughly V^2 (wave-making resistance as V^4), which
  // is why ghosting in light air looks nothing like driving in a breeze. The
  // caller hands over speed already normalised and squared.
  float amp = uCrestHeight * uSpeedNorm * sideAmp;

  // A heeled hull meets the water at a wider section to leeward and a narrower
  // one to windward than its upright waterline beam. Without this the sheet's
  // inner edge climbs out through the leeward topsides and paints foam ON the
  // hull, which is the most conspicuous way a wash sheet can give itself away.
  float hb = halfBeam * max(0.35, 1.0 + 0.9 * abs(uHeel) * (lee * 2.0 - 1.0));

  float reach = uWashWidth * (0.45 + 0.55 * uSpeedNorm) * sideAmp;
  float outboard = hb + t * reach + profile * uCrestOut * uSpeedNorm * sideAmp;

  // The station's fore-and-aft position is the only part of this sheet that is
  // fixed geometry, so it (and only it) is baked into the position attribute.
  vec3 local = vec3(sideSign * outboard, 0.0, position.z);

  vec4 world = modelMatrix * vec4(local, 1.0);
  float lodDistance = length(world.xyz - cameraPosition);

  vec3 waveNormal;
  float jacobian;
  float height;
  vec3 oceanPos = oceanSurface(world.xz, lodDistance, waveNormal, jacobian, height);

  // Hand off from the hull to the sea across the sheet. At t = 0 the sheet is
  // glued to the hull's own waterline plane, so it can never separate from the
  // topsides; by t = 1 it matches the ocean exactly, including the Gerstner
  // horizontal pinch, so its outer edge cannot show a seam against the water.
  // Blending BOTH the height and the pinch is the point — matching only the
  // height leaves the outer edge sliding across the wave it is supposed to lie in.
  // Hand over early. The hull's fitted waterline plane and the local sea surface
  // can differ by a good part of a metre in a seaway (the plane is a four-point
  // average, the sea under any one point is not), and dragging that difference
  // out to the edge of the sheet leaves a white shelf standing proud of the
  // water. Reaching the sea by a third of the way out keeps the join tight.
  float blend = smoothstep(0.04, 0.42, t);
  vec2 xz = mix(world.xz, oceanPos.xz, blend);
  // Clamped to within a hand's breadth of the real surface. The hull's waterline
  // is a FITTED PLANE through four probes, and in a steep sea the actual water
  // under any one point can be most of a metre away from it; anchored to the
  // plane alone, the sheet's inner edge becomes a white shelf standing in the
  // air beside a hull that is momentarily flying. Clamping keeps the wash on the
  // water in every sea state while still letting it follow the hull's own trim
  // in the ordinary case where the two nearly agree.
  float anchorY = clamp(uWaterlineY, oceanPos.y - 0.25, oceanPos.y + 0.25);
  float baseY = mix(anchorY, oceanPos.y, blend);

  vec3 finalPos = vec3(xz.x, baseY + amp * profile * lobe + uLift, xz.y);

  vWorldPos = finalPos;
  vWash = vec4(s, t, lobe * profile, sideAmp);
  vSurfaceNormal = waveNormal;

  // Named mvPosition because three's fog chunk reads exactly that identifier
  // out of the surrounding scope to build its view-space depth and direction.
  vec4 mvPosition = viewMatrix * vec4(finalPos, 1.0);
  gl_Position = projectionMatrix * mvPosition;

  #include <fog_vertex>
}
`

const fragmentShader = /* glsl */ `
uniform sampler2D uFoamMap;
uniform vec3 uSunDirection;
uniform vec3 uSunColor;
uniform vec3 uFoamColor;
uniform float uSpeedNorm;

varying vec3 vWorldPos;
varying vec4 vWash;
varying vec3 vSurfaceNormal;

#include <common>
#include <fog_pars_fragment>

${FOAM_GRAIN_GLSL}

void main() {
  float s = vWash.x;
  float t = vWash.y;
  float crest = vWash.z;
  float sideAmp = vWash.w;

  // The froth band that hugs the topsides. Present even at low speed — a hull
  // sitting in water is wetted and slightly bubbly at the join whatever it is
  // doing — but it comes alive with way on.
  float hug = 1.0 - smoothstep(0.0, 0.30, t);
  float band = hug * (0.22 + 0.78 * uSpeedNorm) * sideAmp;

  // Foam on the crest of the bow and quarter waves, and a broader aerated skirt
  // where the wave is spilling down its own outboard face.
  float breaking = crest * (0.55 + 0.95 * uSpeedNorm) * sideAmp;
  // The very front of the sheet is where the stem is actually tearing the water
  // open: densest foam anywhere on the boat, and it sheets outboard.
  float stem = (1.0 - smoothstep(0.0, 0.22, s)) * uSpeedNorm * (1.0 - smoothstep(0.0, 0.7, t));

  float mask = clamp(max(band, max(breaking, stem * 1.25)), 0.0, 1.0);
  // Fade IN off the hull, not just out at the far edge.
  //
  // Every term above peaks at t = 0, which is the one place this sheet must not
  // paint: its inner edge is authored in an UNHEELED frame (the mesh takes yaw
  // only) while the hull it hugs is heeled, so the leaned topsides swing out
  // across it and the densest froth in the shader gets drawn up the planking as
  // a hard-edged slab. At 12 degrees on this hull that is about 15 cm of
  // overlap, which is exactly the scale of the artefact.
  //
  // Fading the first ~14% of the reach costs nothing real — foam belongs
  // ALONGSIDE a hull, and the join itself is the wet band the hull's own
  // material already draws — and it makes the sheet robust to heel instead of
  // correct only when upright.
  mask *= smoothstep(0.0, 0.14, t);
  // Fade the outer edge to nothing so the sheet never ends on a visible contour.
  mask *= 1.0 - smoothstep(0.34, 0.92, t);
  if (mask <= 0.002) discard;

  // Finer grain than the open sea's whitecaps: this foam is being made right
  // now, and fresh foam is small-bubbled. It coarsens as it ages, which is what
  // the wake ribbon downstream of here shows.
  float grain = foamGrain(uFoamMap, vWorldPos.xz, vec2(0.0), 3.2);
  // The dense end stops short of zero on purpose. Driving the cut to 0 makes
  // every clump punch through at once and the wash turns into a snowfield; real
  // froth, even at its thickest, has water visible between the bubble rafts.
  float cut = mix(1.04, 0.06, pow(mask, 0.55));
  float foam = smoothstep(cut, cut + 0.2, grain);

  vec3 L = normalize(uSunDirection);
  float sunLit = 0.45 + 0.55 * max(dot(normalize(vSurfaceNormal), L), 0.0);
  vec3 shade = (uFoamColor * (0.55 + 0.45 * sunLit) + uSunColor * 0.12 * sunLit)
    * (0.62 + 0.55 * grain);

  float aerated = mask * mask * 0.30;
  gl_FragColor = vec4(shade, clamp(foam * 0.86 + aerated, 0.0, 1.0));

  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  #include <fog_fragment>
}
`

export const createHullWash = (inputs: HullWashInputs): HullWash => {
  const w = RENDER_PARAMS.wake

  const vertexCount = WASH_STATIONS * WASH_COLUMNS * 2
  const positions = new Float32Array(vertexCount * 3)
  const wash = new Float32Array(vertexCount * 4)

  let v = 0
  for (let side = 0; side < 2; side++) {
    const sign = side === 0 ? -1 : 1
    for (let i = 0; i < WASH_STATIONS; i++) {
      const s = i / (WASH_STATIONS - 1)
      const station = washStation(s, w.washAftM)
      for (let c = 0; c < WASH_COLUMNS; c++) {
        const t = c / (WASH_COLUMNS - 1)
        // Only z is real geometry; x and y are produced by the vertex program
        // from the shape uniforms, so they stay 0 here.
        positions[v * 3 + 2] = station.z
        wash[v * 4] = s
        wash[v * 4 + 1] = t
        wash[v * 4 + 2] = sign
        wash[v * 4 + 3] = station.halfBeam
        v++
      }
    }
  }

  const quads = 2 * (WASH_STATIONS - 1) * (WASH_COLUMNS - 1)
  const indices = new Uint32Array(quads * 6)
  let k = 0
  for (let side = 0; side < 2; side++) {
    const base = side * WASH_STATIONS * WASH_COLUMNS
    for (let i = 0; i < WASH_STATIONS - 1; i++) {
      for (let c = 0; c < WASH_COLUMNS - 1; c++) {
        const a = base + i * WASH_COLUMNS + c
        const b = a + 1
        const d = a + WASH_COLUMNS
        const e = d + 1
        indices[k++] = a
        indices[k++] = d
        indices[k++] = b
        indices[k++] = b
        indices[k++] = d
        indices[k++] = e
      }
    }
  }

  const geometry = new BufferGeometry()
  geometry.setAttribute('position', new BufferAttribute(positions, 3))
  geometry.setAttribute('aWash', new BufferAttribute(wash, 4))
  geometry.setIndex(new BufferAttribute(indices, 1))
  // The vertex program moves every vertex off its authored position, so an
  // auto-computed sphere would be meaningless; the mesh is never culled anyway.
  geometry.boundingSphere = new Sphere(new Vector3(0, 0, 0), 30)

  const material = new ShaderMaterial({
    uniforms: {
      ...UniformsUtils.clone(UniformsLib.fog),
      uWaves: inputs.waveUniforms.uWaves,
      uWaveTime: inputs.waveUniforms.uWaveTime,
      uCellSlope: inputs.waveUniforms.uCellSlope,
      uCellFloor: inputs.waveUniforms.uCellFloor,
      uFoamMap: { value: inputs.foamMap },
      uSunDirection: { value: inputs.sunDirection.clone() },
      uSunColor: { value: new Color(RENDER_PARAMS.water.sunColor) },
      uFoamColor: { value: new Color(RENDER_PARAMS.water.foamColor) },
      uSpeedNorm: { value: 0 },
      uHeel: { value: 0 },
      uWaterlineY: { value: 0 },
      uCrestHeight: { value: w.bowCrestM },
      uCrestOut: { value: w.bowCrestOutM },
      uCrestPeak: { value: w.bowCrestPeak },
      uWashWidth: { value: w.washWidthM },
      uHeelAsymmetry: { value: w.heelAsymmetry },
      uLift: { value: w.liftM },
    },
    vertexShader,
    fragmentShader,
    fog: true,
    transparent: true,
    depthWrite: false,
    side: DoubleSide,
  })

  const mesh = new Mesh(geometry, material)
  mesh.name = 'hull-wash'
  mesh.frustumCulled = false
  // Drawn after the ocean and after the boat: it is a film over both, and with
  // depth writing off the draw order is the only thing deciding what lands on
  // top of what.
  mesh.renderOrder = 2

  const u = material.uniforms

  return {
    mesh,
    update(x, z, yawRad, state) {
      mesh.position.set(x, 0, z)
      mesh.rotation.y = yawRad
      // Squared and normalised: the crest a hull throws goes as V^2, so this is
      // the shape of the physics rather than a linear ramp that would make a
      // drifting boat look like it is doing four knots.
      const n = Math.min(1, Math.max(0, Math.abs(state.speedMs) / w.fullSpeedMs))
      u.uSpeedNorm.value = n * n
      u.uHeel.value = state.heelRad
      u.uWaterlineY.value = state.waterlineY
    },
    dispose() {
      mesh.removeFromParent()
      geometry.dispose()
      material.dispose()
    },
  }
}
