import { Color, DoubleSide, Matrix4, ShaderMaterial, UniformsLib, UniformsUtils, Vector2, Vector3 } from 'three'
import type { Texture } from 'three'
import { RENDER_PARAMS } from '../renderParams'
import {
  FOAM_GRAIN_GLSL,
  FOAM_HISTORY_GLSL,
  FOAM_TRAIL_DECAY_A,
  FOAM_TRAIL_DECAY_B,
} from '../wake/foamGLSL'
import { OCEAN_WAVE_COUNT, OCEAN_WAVE_STRIDE } from './waveField'
import type { OceanWaveTable } from './waveField'
import { OCEAN_WAVE_FUNCTIONS_GLSL, OCEAN_WAVE_UNIFORMS_GLSL } from './waveGLSL'

/**
 * The ocean surface shader.
 *
 * A custom ShaderMaterial rather than a patched MeshStandardMaterial, because
 * almost nothing about water is a PBR surface. The four things that actually
 * make water read as water — Fresnel-weighted reflection against a body colour,
 * light scattering THROUGH a crest from behind, a broad anisotropic sun path,
 * and foam driven by where the surface is folding — are none of them expressible
 * as roughness and metalness. Trying to bend the standard model into them is how
 * you end up with the polished-linoleum look this replaces.
 *
 * Vertex: sums the shared Gerstner table (waveGLSL.ts) at WORLD coordinates and
 * carries the surface normal, the folding Jacobian and the crest height forward
 * as varyings. World coordinates are what anchor the sea: the mesh slides under
 * the camera every frame and the waves do not move with it.
 *
 * Fragment: layers sub-geometric ripple normals under the geometric ones, then
 * shades. Every term is separately tunable through RENDER_PARAMS.water because
 * this surface is tuned by looking at it, not by reasoning about it.
 */

/** Named so the reflection and the shading agree on which way the sun is. */
export interface OceanMaterialInputs {
  /** Normalized direction from the surface TOWARD the sun. */
  readonly sunDirection: Vector3
  readonly reflectionTexture: Texture
  readonly reflectionMatrix: Matrix4
  readonly rippleMap: Texture
  readonly foamMap: Texture
  /** Local grid cell size per metre of camera distance (oceanGeometry). */
  readonly cellSlope: number
  readonly cellFloor: number
}

const vertexShader = /* glsl */ `
${OCEAN_WAVE_UNIFORMS_GLSL}
uniform mat4 uReflectionMatrix;

varying vec3 vWorldPos;
varying vec3 vWaveNormal;
varying float vJacobian;
varying float vHeight;
varying vec4 vReflectUv;
/** Folding a moment ago, at two lags — the foam trail. See foamGLSL.ts. */
varying vec2 vFoldPast;

#include <common>
#include <fog_pars_vertex>

${OCEAN_WAVE_FUNCTIONS_GLSL}
${FOAM_HISTORY_GLSL}

void main() {
  // Rest position in WORLD space. The mesh is translated under the camera each
  // frame; feeding world (not local) coordinates into the wave sum is what
  // stops the wave pattern travelling with the boat.
  vec4 rest = modelMatrix * vec4(position, 1.0);

  // Distance from the eye drives the per-component LOD fade. Measured on the
  // UNDISPLACED point: using the displaced one would make the fade depend on
  // its own output.
  float lodDistance = length(rest.xyz - cameraPosition);

  vec3 waveNormal;
  float jacobian;
  float height;
  vec3 displaced = oceanSurface(rest.xz, lodDistance, waveNormal, jacobian, height);

  vWorldPos = displaced;
  vWaveNormal = waveNormal;
  vJacobian = jacobian;
  vHeight = height;
  // Foam is aerated water and stays with the WATER, not with the wave that
  // aerated it. Asking the field what this same column was doing a moment ago
  // is what lets the fragment shader leave foam behind a passing crest.
  vFoldPast = oceanFoldHistory(rest.xz, lodDistance);
  vReflectUv = uReflectionMatrix * vec4(displaced, 1.0);

  vec4 mvPosition = viewMatrix * vec4(displaced, 1.0);
  gl_Position = projectionMatrix * mvPosition;

  #include <fog_vertex>
}
`

const fragmentShader = /* glsl */ `
uniform vec3 uSunDirection;
uniform vec3 uSunColor;
uniform vec3 uDeepColor;
uniform vec3 uShallowColor;
uniform vec3 uSssColor;
uniform vec3 uFoamColor;
uniform sampler2D uReflection;
uniform sampler2D uRippleMap;
uniform sampler2D uFoamMap;
uniform vec2 uWindDir;
uniform float uTime;
uniform float uSignificantHeight;
uniform float uReflectionStrength;
uniform float uDistortion;
uniform float uReflectionClamp;
uniform float uAmbientReflect;
uniform float uSunDiffuse;
uniform float uSssStrength;
uniform float uSpecularStrength;
uniform float uGlitterStrength;
uniform float uFoamThreshold;
uniform float uFoamSoftness;
uniform float uFoamCrest;
uniform float uDetailStrength;
uniform vec3 uDetailScales;
uniform float uDriftSpeed;

varying vec3 vWorldPos;
varying vec3 vWaveNormal;
varying float vJacobian;
varying float vHeight;
varying vec4 vReflectUv;
varying vec2 vFoldPast;

#include <common>
#include <fog_pars_fragment>
// No tonemapping_pars / colorspace_pars include here: the renderer already
// prepends both to every non-raw ShaderMaterial's fragment prefix, and
// including them again redefines their functions and fails to link.

${FOAM_GRAIN_GLSL}

/**
 * One octave of sub-geometric ripple. Sampled in WORLD metres (not UV) so the
 * detail is anchored to the sea exactly like the geometry is, and drifting
 * downwind at a scale-dependent rate — short ripples ride the surface faster
 * than long ones, and matching drift rates is a tell.
 */
vec3 rippleOctave(vec2 worldXZ, float scaleM, float speed, float rotation) {
  float c = cos(rotation);
  float s = sin(rotation);
  vec2 rotated = vec2(worldXZ.x * c - worldXZ.y * s, worldXZ.x * s + worldXZ.y * c);
  vec2 uv = rotated / scaleM + uWindDir * (uTime * speed);
  vec4 t = texture2D(uRippleMap, uv);
  return vec3(t.xy * 2.0 - 1.0, t.z);
}

void main() {
  vec3 viewVec = cameraPosition - vWorldPos;
  float dist = length(viewVec);
  vec3 V = viewVec / dist;

  // The eye genuinely goes under crests — a helm view sits about a metre above
  // the waterline and the sea is metres tall. Single-sided water would cull
  // those faces and punch a hole straight through to the sky, which is the
  // ugliest failure this surface can have. Flip the normal instead and shade
  // the back face as water seen from below.
  float facing = gl_FrontFacing ? 1.0 : -1.0;
  vec3 geoNormal = normalize(vWaveNormal) * facing;

  // --- Sub-geometric detail -------------------------------------------------
  // Three octaves, counter-rotated so no two ever line up into a visible tile,
  // fading out with distance because past a few hundred metres a half-metre
  // ripple is smaller than a pixel and only contributes aliasing.
  float detailFade = 1.0 - smoothstep(300.0, 2600.0, dist);
  float fineFade = 1.0 - smoothstep(18.0, 140.0, dist);

  vec3 d0 = rippleOctave(vWorldPos.xz, uDetailScales.x, uDriftSpeed * 0.35, 0.0);
  vec3 d1 = rippleOctave(vWorldPos.xz, uDetailScales.y, uDriftSpeed * 0.75, 2.2);
  vec3 d2 = rippleOctave(vWorldPos.xz, uDetailScales.z, uDriftSpeed * 1.5, 4.4);

  vec2 slope = (d0.xy + d1.xy * 0.8) * detailFade + d2.xy * 0.55 * fineFade;
  slope *= uDetailStrength;

  // Rebuild the perturbed normal in the geometric surface's tangent frame
  // rather than in world XZ, so detail leans with a wave face instead of
  // sliding off it.
  vec3 tangent = normalize(vec3(1.0, 0.0, 0.0) - geoNormal * geoNormal.x);
  vec3 bitangent = cross(geoNormal, tangent);
  vec3 N = normalize(geoNormal + tangent * slope.x + bitangent * slope.y);

  // --- Fresnel --------------------------------------------------------------
  // Schlick against water's real 0.02 normal-incidence reflectance. The floor
  // is what keeps the surface from going black straight down; the ceiling stops
  // the horizon becoming a pure mirror and losing all its wave structure.
  float cosTheta = clamp(dot(N, V), 0.0, 1.0);
  // Ceiling well below the flat-water 1.0. Schlick assumes a mirror-smooth
  // interface; a real sea at grazing incidence is a field of tilted facets that
  // shadow and mask each other, so far less of the sky actually reaches the eye
  // than the smooth-surface term predicts. Left at 0.94 the entire horizon half
  // of the frame becomes reflected sky and the sea loses its own colour.
  float fresnel = clamp(0.02 + 0.98 * pow(1.0 - cosTheta, 5.0), 0.02, 0.72);

  // --- Reflection -----------------------------------------------------------
  // Projective sample of the mirror pass, pushed around by the surface normal
  // so the reflection is BROKEN BY THE WAVES rather than smeared. The offset
  // shrinks with distance because a fixed screen-space offset would tear the
  // horizon apart while barely touching the foreground.
  vec2 reflectUv = vReflectUv.xy / max(vReflectUv.w, 1e-4);
  float distortFalloff = 1.0 / (1.0 + dist * 0.035);
  // Shrink the offset at grazing angles — but only part way. That is where the
  // projective mapping is most compressed, so a large offset there jumps the
  // sample across the reflected horizon and paints a hard dark thread down every
  // crest silhouette. Shrinking it to 0.28 killed the thread and bought a worse
  // tell: grazing angles are exactly where a reflection is most of what you see,
  // so a tall object (a hull, a mast) came back as an unbroken vertical smear
  // that crossed crest and trough alike. 0.55 is the most break-up the sample
  // survives without the thread returning.
  reflectUv += N.xz * uDistortion * distortFalloff * (0.55 + 0.45 * cosTheta);

  // Then break the reflection ACROSS itself, vertically only.
  //
  // A water reflection is stretched along the view-vertical, so what makes a
  // mirrored mast read as reflected rather than pasted is that the surface
  // chops it into horizontal bands — each wave face samples a different height
  // of the thing above it. An isotropic offset cannot do that: it slides the
  // whole image sideways. This displaces the sample's v by the fine slope, so a
  // vertical feature is cut into bands at the ripple scale while a horizontal
  // one (the sky, the horizon) barely moves and the thread stays away.
  reflectUv.y += slope.x * uDistortion * distortFalloff * 2.2;
  // Non-negative before anything else touches it. The mirror target is a
  // filtered half-float, and a single sub-zero texel run through the reciprocal
  // compression below explodes into a bright negative that tone-maps to a
  // magenta thread along a wave contour.
  vec3 reflected = max(texture2D(uReflection, clamp(reflectUv, 0.001, 0.999)).rgb, vec3(0.0));

  // The mirror pass renders to a half-float target, which three deliberately
  // leaves un-tone-mapped: the sky within a few degrees of the sun comes back
  // at tens of units. Reflected verbatim, the entire sun half of the sea lands
  // past the ACES shoulder and flattens into one white shape with no wave
  // structure left in it. Clamping keeps that region bright but still
  // MODULATED, and leaves headroom above it for the specular path — which is
  // what should be the brightest thing in frame.
  // Reinhard-style roll-off rather than a hard min(): clipping made the whole
  // sun side land on one identical value and erased the wave structure inside
  // it, which is exactly the failure the clamp was there to prevent. This
  // compresses toward the ceiling while keeping every gradient ordered.
  reflected = reflected / (1.0 + reflected / uReflectionClamp);

  // --- Body colour ----------------------------------------------------------
  // Deep where you look through a lot of water (troughs, steep angles), lighter
  // where a crest is thin. The ramp is in units of significant wave height so
  // it holds up in a calm and a blow alike.
  float heightNorm = vHeight / max(0.25, uSignificantHeight);
  float thin = smoothstep(-1.1, 1.1, heightNorm);
  vec3 body = mix(uDeepColor, uShallowColor, 0.16 + 0.42 * thin);
  // A hint of the sky's own colour bleeds into the body at grazing angles, the
  // way real water picks up its surroundings before the specular does.
  body = mix(body, uShallowColor, smoothstep(0.55, 0.0, cosTheta) * 0.25);

  // A little of the reflection leaks in below the Fresnel weight, standing in
  // for the ambient sky this shader has no environment map for. Without it the
  // anti-solar half of the sea — where Fresnel is small and the sky is dark —
  // collapses to one flat body colour with no wave shading at all.
  body += reflected * uAmbientReflect;

  // --- Direct sun on the body ----------------------------------------------
  // Water is not Lambertian, but the light that refracts through the interface,
  // scatters off the particulate load and comes back out IS diffuse — and it is
  // the only cue telling you where the sun is when you look at a wave face that
  // is not mirroring it back at you.
  //
  // Without this term every one of the sun's photons reached the eye through
  // the specular lobe alone, so the sea's colour was identical on the
  // sun-facing and anti-solar sides of the same crest: measured at (60,93,95)
  // against (66,88,96), a difference of six units in the wrong direction. The
  // whole sea read as ambient-lit no matter how low or how warm the sun was
  // staged, and the glitter path read as a decal because it was the only thing
  // in frame that knew the sun existed.
  //
  // Weighted by (1 - fresnel) because this is the light that got IN: at grazing
  // angles almost everything reflects and almost nothing refracts, which is
  // also what keeps the term from washing out the horizon where it would
  // otherwise fight the reflection it is competing with.
  float ndl = max(dot(N, normalize(uSunDirection)), 0.0);
  body += uSunColor * uSunDiffuse * ndl * (1.0 - fresnel);

  vec3 color = mix(body, reflected, fresnel * uReflectionStrength);

  // --- Subsurface scattering ------------------------------------------------
  // The single term that makes water read as WET rather than as a shiny solid:
  // sunlight entering the back of a crest, scattering inside the thin water and
  // leaving toward the eye. Only near crests (light has to get through a thin
  // section), only when backlit, and suppressed where the surface is already
  // acting as a mirror.
  vec3 L = normalize(uSunDirection);
  vec3 scatterDir = normalize(-L + N * 0.55);
  float backlit = pow(max(dot(V, scatterDir), 0.0), 4.5);
  float crest = smoothstep(0.1, 1.0, heightNorm);
  float folding = smoothstep(1.0, 0.45, vJacobian);
  float sss = backlit * crest * (0.4 + 0.6 * folding) * (1.0 - fresnel);
  color += uSssColor * uSunColor * (uSssStrength * sss);

  // --- Sun specular ---------------------------------------------------------
  // Anisotropic on purpose. An isotropic highlight gives a round hotspot; real
  // sun on water gives a long PATH toward the observer, because the slope
  // distribution the eye integrates over is far wider along the sun's azimuth
  // than across it. Two roughnesses in a sun-aligned tangent frame reproduce
  // that shape for the cost of one exponential.
  vec3 H = normalize(L + V);
  vec2 sunAz = normalize(L.xz + vec2(1e-5, 0.0));
  vec3 sunTangent = normalize(vec3(sunAz.x, 0.0, sunAz.y) - N * dot(vec3(sunAz.x, 0.0, sunAz.y), N));
  vec3 sunBitangent = cross(N, sunTangent);

  float hn = max(dot(H, N), 1e-4);
  float hx = dot(H, sunTangent);
  float hy = dot(H, sunBitangent);
  // Along the sun's azimuth the lobe is four times as wide as across it. That
  // ratio, not the absolute width, is what turns a round hotspot into a path
  // running from the sun toward the observer.
  float roughAlong = 0.085;
  float roughAcross = 0.021;
  float exponent = (hx * hx / (roughAlong * roughAlong) + hy * hy / (roughAcross * roughAcross)) / (hn * hn);
  // Peak-normalised to 1: the strengths below are then readable as "how bright
  // is the brightest point of the sun path", instead of being divided by a
  // roughness product that changes meaning every time the lobe is retuned.
  float glint = exp(-exponent);

  // Glitter: the same path, chopped into individual flashes by the ripple
  // map's decorrelated mask channel. Continuous specular reads as a plastic
  // sheen; water sparkles because each facet catches the sun for an instant.
  float sparkleMask = texture2D(uRippleMap, vWorldPos.xz / uDetailScales.z * 0.5 + uWindDir * uTime * uDriftSpeed).a;
  float sparkle = smoothstep(0.42, 0.95, sparkleMask) * fineFade;
  float specular = glint * (uSpecularStrength + uGlitterStrength * sparkle);
  color += uSunColor * specular * fresnel;

  // --- Foam -----------------------------------------------------------------
  // Driven by the Jacobian, i.e. by where the Gerstner map is actually
  // compressing surface area. That is physically where a wave breaks, which is
  // why the foam lands on crest faces and streaks down their leeward side
  // instead of dusting the sea at random.
  float fold = smoothstep(uFoamThreshold, uFoamThreshold - uFoamSoftness, vJacobian);
  // ...and by where it WAS folding, a moment ago. Foam is aerated water: the
  // crest moves on at the phase speed and the bubbles stay put, so a whitecap is
  // always a trail behind a break, never a decal locked to it. Two lags, each
  // entering at a lower weight and through a slightly wider threshold, so an old
  // patch is fainter AND has spread — which is what a dissipating raft does.
  float foldA = smoothstep(uFoamThreshold + 0.02, uFoamThreshold - uFoamSoftness, vFoldPast.x);
  float foldB = smoothstep(uFoamThreshold + 0.05, uFoamThreshold - uFoamSoftness, vFoldPast.y);
  float spill = smoothstep(0.72, 1.15, heightNorm) * uFoamCrest;
  float foamMask = clamp(
    max(fold, max(foldA * ${FOAM_TRAIL_DECAY_A.toFixed(2)}, foldB * ${FOAM_TRAIL_DECAY_B.toFixed(2)})) + spill,
    0.0,
    1.0
  );

  // Drift is slow and downwind: bubble rafts are pushed by the wind across the
  // water they are floating on, which is a metre a minute, not a wave speed.
  vec2 drift = uWindDir * uTime * 0.012;
  // Grain scale 1.6, not 1.0. At unity the clumps come out around 0.7 m, which
  // looks right from a metre above the water and reads as cotton wool from a
  // masthead — and the masthead is where a wake is actually judged. Real
  // whitecap bubble rafts have structure down to a few centimetres, so erring
  // fine costs nothing (the mip chain takes it away at distance) while erring
  // coarse cannot be recovered at any range.
  float foamTex = foamGrain(uFoamMap, vWorldPos.xz, drift, 1.6);
  // A dissolve, not a blend: the folding mask lowers the level at which the
  // texture punches through, so foam GROWS out of the bubble clumps as the wave
  // steepens. Cross-fading toward a flat foam colour instead would give the
  // airbrushed blobs that read as CG on sight.
  //
  // The no-foam end of the ramp sits ABOVE the grain's ceiling on purpose. At
  // 0.92 the brightest few percent of the noise punched through everywhere the
  // mask was zero, and open water between the crests picked up a dusting of
  // white confetti — foam where nothing was breaking at all.
  float cut = mix(1.04, 0.02, pow(foamMask, 0.55));
  float foam = smoothstep(cut, cut + 0.16, foamTex);
  foam *= 1.0 - smoothstep(700.0, 2200.0, dist);

  float sunLit = 0.45 + 0.55 * max(dot(geoNormal, L), 0.0);
  // Modulated by the grain, not flat. A constant foam colour is what turns a
  // raft into a paper cut-out: real foam is a depth of bubbles, so the thick
  // middle of a clump is near-white while its thin edges still show the water
  // through them.
  vec3 foamShade = (uFoamColor * (0.55 + 0.45 * sunLit) + uSunColor * 0.12 * sunLit)
    * (0.66 + 0.5 * foamTex);
  color = mix(color, foamShade, foam * 0.94);

  // Seen from below, water is a dark ceiling with the sky punched through the
  // Snell window. Not a full underwater model — this exists so a dunked camera
  // sees WATER for the frame or two it is under, not a hole.
  color = mix(uDeepColor * 0.55 + reflected * 0.08, color, step(0.0, facing) * 0.75 + 0.25);

  gl_FragColor = vec4(max(color, vec3(0.0)), 1.0);

  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  #include <fog_fragment>
}
`

export interface OceanMaterialHandle {
  readonly material: ShaderMaterial
  /**
   * Point the shader at a freshly built wave table. The table's Float32Array is
   * handed to the uniform AS IS — three uploads a flat float array to a vec4[]
   * uniform verbatim — so the GPU literally reads the bytes the CPU sampler
   * sums. There is no repacking step to get wrong, and no path by which the two
   * halves of the app could end up on different seas.
   */
  uploadWaveTable(table: OceanWaveTable): void
}

export const createOceanMaterial = (inputs: OceanMaterialInputs): OceanMaterialHandle => {
  const p = RENDER_PARAMS.water

  const material = new ShaderMaterial({
    uniforms: {
      // Cloned, not shared: three writes the scene's fog into whichever
      // uniforms object the material owns, and sharing UniformsLib's would
      // couple this material to every other fogged ShaderMaterial.
      ...UniformsUtils.clone(UniformsLib.fog),
      uWaves: { value: new Float32Array(OCEAN_WAVE_COUNT * OCEAN_WAVE_STRIDE) },
      uWaveTime: { value: 0 },
      uCellSlope: { value: inputs.cellSlope },
      uCellFloor: { value: inputs.cellFloor },
      uReflectionMatrix: { value: inputs.reflectionMatrix },
      uReflection: { value: inputs.reflectionTexture },
      uRippleMap: { value: inputs.rippleMap },
      uFoamMap: { value: inputs.foamMap },
      uSunDirection: { value: inputs.sunDirection.clone() },
      uSunColor: { value: new Color(p.sunColor) },
      uSunDiffuse: { value: p.sunDiffuse },
      uDeepColor: { value: new Color(p.deepColor) },
      uShallowColor: { value: new Color(p.shallowColor) },
      uSssColor: { value: new Color(p.sssColor) },
      uFoamColor: { value: new Color(p.foamColor) },
      uWindDir: { value: new Vector2(0, 1) },
      uTime: { value: 0 },
      uSignificantHeight: { value: 1 },
      uReflectionStrength: { value: p.reflectionStrength },
      uDistortion: { value: p.distortion },
      uReflectionClamp: { value: p.reflectionClamp },
      uAmbientReflect: { value: p.ambientReflect },
      uSssStrength: { value: p.sssStrength },
      uSpecularStrength: { value: p.specularStrength },
      uGlitterStrength: { value: p.glitterStrength },
      uFoamThreshold: { value: p.foamThreshold },
      uFoamSoftness: { value: p.foamSoftness },
      uFoamCrest: { value: p.foamCrest },
      uDetailStrength: { value: p.detailStrength },
      uDetailScales: { value: new Vector3(...p.detailScalesM) },
      uDriftSpeed: { value: p.driftSpeed },
    },
    vertexShader,
    fragmentShader,
    fog: true,
    // Double-sided so a camera that dips under a crest still sees water. There
    // is no back-face cost worth mentioning here: the sea is one convex-ish
    // sheet and almost every back face is occluded by the front of the same
    // wave.
    side: DoubleSide,
  })

  const uploadWaveTable = (table: OceanWaveTable): void => {
    material.uniforms.uWaves.value = table.data
    material.uniforms.uSignificantHeight.value = table.significantHeightM
  }

  return { material, uploadWaveTable }
}
