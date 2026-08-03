import { OCEAN_WAVE_COUNT } from '../ocean/waveField'
import { OCEAN_LOD_CUT_SAMPLES, OCEAN_LOD_FULL_SAMPLES } from '../ocean/waveGLSL'

/**
 * The one definition of what foam LOOKS like, shared by the ocean's whitecaps
 * and by everything the boat lays down.
 *
 * There are two of them here rather than one because they answer different
 * questions and only the second is specific to the sea:
 *
 *   FOAM_GRAIN_GLSL     given a world position, how granular is the foam here
 *   FOAM_HISTORY_GLSL   given a rest position, was this water folding recently
 *
 * The first is why wake foam and whitecap foam are the same substance. A wake
 * with its own noise function is the fastest way to make a boat look composited
 * into a photograph of the sea rather than sailing on it, and the seam shows
 * worst exactly where it matters most — the metre of water either side of the
 * hull, where the bow wave's froth and the sea's own whitecaps touch.
 */

/**
 * World-anchored granular foam.
 *
 * Three samples of the shared cellular tile at three incommensurate world
 * scales, from `oceanTextures.createFoamTexture`:
 *
 *   .r  bubble mass at ~1 m clumps      the substance
 *   .g  patch mask at ~10 m             where foam is allowed to be at all
 *   .b  bubble walls at ~10 cm          the rims that make it read as bubbles
 *
 * All three sampled in WORLD metres, never in a mesh UV. That is what anchors
 * the grain to the sea: the ocean disc slides under the camera every frame and
 * the wake ribbon is rebuilt from scratch every frame, and a UV-space grain on
 * either would swim. It also means the same patch of water shows the same
 * bubbles whether the ocean shader or the wake shader happens to be drawing it.
 *
 * `drift` is a world-metre offset the caller advances with time — downwind for
 * whitecaps, along the track for a wake. `scale` compresses the whole stack for
 * surfaces that want a finer grain than the open sea (a bow wave's froth is
 * physically finer-bubbled than a whitecap, because it is being made right now
 * rather than having had a minute to coalesce).
 */
export const FOAM_GRAIN_GLSL = /* glsl */ `
float foamGrain(sampler2D foamMap, vec2 worldXZ, vec2 drift, float scale) {
  // Named raft, not patch: GLSL reserves "patch" (tessellation control), and a
  // reserved-word collision here fails the whole ocean shader to compile.
  //
  // Four taps at deliberately incommensurate world frequencies. The two mass
  // taps are an octave and a half apart so a clump has grain INSIDE it — one
  // scale alone gives white paper cut-outs, which is the failure mode a purely
  // cellular basis falls into if you stop at one octave.
  // Frequencies raised ~4x from a first pass that sampled the mass tap at a
  // 7.7 m period. Cellular noise at that scale does not read as foam: each cell
  // is wider than a wave is tall, so a breaking crest came out as a scatter of
  // metre-wide white chunks that read as ice floes or popcorn on the water.
  // Real whitecap structure is decimetre-scale bubble rafts, so the mass tap
  // belongs near a 2 m period and the fine tap well under a metre. The long
  // raft tap stays comparatively coarse on purpose - that one is not bubbles,
  // it is the patchiness of WHERE foam sits, which really is a tens-of-metres
  // phenomenon.
  // Raised again for Biscayne Bay. Foam grain has to scale with the WAVES, not
  // just be small in absolute terms: crest length here is metres rather than
  // tens of metres, so a bubble raft sized for an ocean whitecap covers a whole
  // bay crest and reads as a dropped napkin. The raft tap moves least — where
  // foam sits is still a larger-scale patchiness than what it is made of.
  float mass  = texture2D(foamMap, worldXZ * (1.05  * scale) + drift).r;
  float fine  = texture2D(foamMap, worldXZ * (3.60  * scale) + drift * 0.6).r;
  float raft  = texture2D(foamMap, worldXZ * (0.085 * scale) - drift * 1.6).g;
  float walls = texture2D(foamMap, worldXZ * (3.90  * scale) + drift * 0.45).b;

  // Mass gated by the raft mask, then the walls added ON TOP OF the mass rather
  // than mixed with it: a rim only exists where there is foam to have a rim, and
  // adding them unconditionally sprays bright specks across open water.
  float body = mass * (0.35 + 0.75 * raft);
  // Clamped to [0,1] and MEANT to be: the callers threshold against it, and a
  // basis whose ceiling drifts above 1 leaks foam onto glassy water because the
  // no-foam cut can no longer be placed above the noise floor.
  return clamp(body * (0.55 + 0.6 * fine) + walls * body * 0.55, 0.0, 1.0);
}
`

/**
 * Seconds of history the foam trail carries, and how much of the foam survives
 * to each. Exported so the shader and any test agree on one set of numbers.
 *
 * The lags are chosen against the wave field's own phase speed rather than
 * picked by eye: a 25 m component travels at sqrt(g*lambda/2pi) ~ 6 m/s, so 0.55
 * and 1.25 seconds put the two trailing bands roughly 3 m and 8 m behind the
 * crest that made them. That is the length a real whitecap streak has at this
 * sea state — long enough to read as a trail, short enough that the sea does not
 * turn into a field of stripes.
 */
export const FOAM_LAG_A_S = 0.55
export const FOAM_LAG_B_S = 1.25
export const FOAM_TRAIL_DECAY_A = 0.72
export const FOAM_TRAIL_DECAY_B = 0.40

/**
 * The folding Jacobian of the wave field at two earlier instants.
 *
 * Foam does not vanish when the crest that made it moves on — that is the
 * defect this fixes. The old shader drove whitecaps from the INSTANTANEOUS
 * Jacobian, so foam existed exactly where the surface was folding at this frame
 * and nowhere else: it slid along the crest line locked to the wave, which is
 * both physically wrong (foam is aerated water, it stays with the water, not
 * with the wave) and the reason the sea read as combed.
 *
 * Re-evaluating the Jacobian at the SAME rest coordinate at an earlier time is
 * exactly the right question to ask, and it is cheap: the water column does not
 * move with the wave, so "was this water folding a moment ago" is a pure
 * function of the table already in the uniforms. Both lags share one loop —
 * the direction, wavenumber, LOD weight and spatial dot product are all common,
 * and only the phase differs — so the second lag is nearly free.
 *
 * Jacobian only, deliberately: no displacement, no tangents, no normal. That is
 * a third of the work the full `oceanSurface` does, which is what makes it
 * affordable to run on a 160k-vertex disc.
 *
 * Requires OCEAN_WAVE_UNIFORMS_GLSL to be in scope.
 */
export const FOAM_HISTORY_GLSL = /* glsl */ `
vec2 oceanFoldHistory(vec2 rest, float lodDistance) {
  float cell = max(uCellFloor, lodDistance * uCellSlope);

  float axx = 1.0, azz = 1.0, axz = 0.0;
  float bxx = 1.0, bzz = 1.0, bxz = 0.0;

  for (int i = 0; i < ${OCEAN_WAVE_COUNT}; i++) {
    vec4 a = uWaves[i * 2];
    vec4 b = uWaves[i * 2 + 1];
    vec2 dir = a.xy;
    float k = a.w;

    // The same Nyquist fade the surface itself uses. Without it, components the
    // mesh cannot resolve would report violent folding on distant water and
    // paint a ring of foam at the LOD horizon.
    float lod = smoothstep(cell * ${OCEAN_LOD_CUT_SAMPLES.toFixed(1)}, cell * ${OCEAN_LOD_FULL_SAMPLES.toFixed(1)}, b.w);
    float qak = b.z * lod * k;

    float spatial = k * dot(dir, rest) + b.y;
    float wa = qak * sin(spatial + b.x * (uWaveTime - ${FOAM_LAG_A_S.toFixed(3)}));
    float wb = qak * sin(spatial + b.x * (uWaveTime - ${FOAM_LAG_B_S.toFixed(3)}));

    vec3 outer = vec3(dir.x * dir.x, dir.y * dir.y, dir.x * dir.y);
    axx -= wa * outer.x; azz -= wa * outer.y; axz -= wa * outer.z;
    bxx -= wb * outer.x; bzz -= wb * outer.y; bxz -= wb * outer.z;
  }

  return vec2(axx * azz - axz * axz, bxx * bzz - bxz * bxz);
}
`
