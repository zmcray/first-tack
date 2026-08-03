import { OCEAN_WAVE_COUNT, OCEAN_WAVE_STRIDE } from './waveField'

/** vec4 slots the packed table occupies: two per wave, by the stride's layout. */
const WAVE_VEC4_COUNT = (OCEAN_WAVE_COUNT * OCEAN_WAVE_STRIDE) / 4

/**
 * Vertices per wavelength below which a component is fully faded out on the
 * GPU. Two samples per wavelength is the Nyquist limit — past it a component
 * cannot be represented by the mesh at all and only contributes aliasing.
 */
export const OCEAN_LOD_CUT_SAMPLES = 2.0

/**
 * Vertices per wavelength above which a component is carried at full
 * amplitude. Between this and {@link OCEAN_LOD_CUT_SAMPLES} it ramps, so the
 * fade is never a visible LOD seam.
 *
 * Exported (and interpolated into the GLSL below) rather than written as a
 * literal in the shader, because it is half of the CPU/GPU parity contract:
 * `waveField.test.ts` uses these two numbers plus the geometry's cell schedule
 * to assert how far from the eye the GPU field is still bit-identical to the
 * CPU one. A literal in a shader string could drift from that guarantee
 * silently.
 */
export const OCEAN_LOD_FULL_SAMPLES = 5.0

/**
 * The GPU half of the wave field.
 *
 * This is a transcription of `waveField.ts`'s CPU sum into GLSL, reading the
 * SAME packed table (uploaded verbatim as two vec4 arrays) with the SAME
 * component order. The array size is interpolated from `OCEAN_WAVE_COUNT` so a
 * change to the component count cannot leave the shader indexing past the end
 * of the buffer, and `waveField.test.ts` asserts that every swizzle here lines
 * up with the documented stride.
 *
 * Read this next to `oceanDisplacementFromTable` / `oceanNormalFromTable` /
 * `oceanJacobianFromTable`. Line for line, they are the same expressions. If
 * one changes, both change — a hull floated on the CPU field while the player
 * looks at the GPU field is only correct while these agree.
 *
 * The one deliberate asymmetry is the distance LOD weight. The GPU fades out
 * components whose wavelength has fallen below a few grid cells, because
 * displacing a 200 m triangle by a 3 m wave is not detail, it is noise. That
 * weight is exactly 1.0 for every component within the near field (see
 * `oceanGeometry.ts` for the cell-size schedule), which is the region a hull
 * ever samples, so parity holds where parity matters and the horizon stays
 * clean where it does not.
 */

/** Uniform declarations. Injected into both the vertex program and any
 *  fragment code that needs to re-evaluate the field. */
export const OCEAN_WAVE_UNIFORMS_GLSL = /* glsl */ `
// The packed wave table, uploaded as the CPU's Float32Array with no repacking
// at all: slot 2*i is (dirX, dirZ, amplitude, wavenumber) and slot 2*i+1 is
// (omega, phase, Q*amplitude, wavelength), which is byte-for-byte the stride
// documented in waveField.ts. Handing the GPU the identical buffer — rather
// than de-interleaving it into two arrays on the way — removes the last place
// the two evaluations could disagree.
uniform vec4 uWaves[${WAVE_VEC4_COUNT}];
uniform float uWaveTime;
// Grid cell size grows linearly with distance from the camera; this is the
// slope. Multiplied by distance it gives the local cell edge in metres, which
// is what the per-component LOD weight compares each wavelength against.
uniform float uCellSlope;
uniform float uCellFloor;
`

/**
 * The wave sum itself. `oceanSurface` returns the DISPLACED world position of
 * the surface point whose rest position is `rest`, and writes the analytic
 * normal and the folding Jacobian.
 *
 * `lodDistance` is the distance from the camera at which the sample is being
 * taken; pass 0.0 to evaluate the full, un-faded field (the CPU's definition).
 */
export const OCEAN_WAVE_FUNCTIONS_GLSL = /* glsl */ `
vec3 oceanSurface(vec2 rest, float lodDistance, out vec3 oNormal, out float oJacobian, out float oHeight) {
  // Local grid cell edge. Components finer than a few cells cannot be resolved
  // by the mesh, so they are faded out instead of aliasing into vertex noise.
  float cell = max(uCellFloor, lodDistance * uCellSlope);

  vec3 displaced = vec3(rest.x, 0.0, rest.y);

  // Surface tangents, seeded with the identity: dP/dx and dP/dz of an
  // undisplaced plane are (1,0,0) and (0,0,1).
  vec3 dPdx = vec3(1.0, 0.0, 0.0);
  vec3 dPdz = vec3(0.0, 0.0, 1.0);

  // Horizontal Jacobian, seeded with the identity for the same reason.
  float jxx = 1.0;
  float jzz = 1.0;
  float jxz = 0.0;

  for (int i = 0; i < ${OCEAN_WAVE_COUNT}; i++) {
    vec4 a = uWaves[i * 2];
    vec4 b = uWaves[i * 2 + 1];
    vec2 dir = a.xy;
    float k = a.w;

    // Kill the component once it has fewer than ~2 vertices per wavelength (it
    // is past Nyquist and can only alias), ramping in by 5 vertices per
    // wavelength where the mesh resolves it cleanly. Smooth, so the fade is
    // never a visible LOD seam. At these numbers the shortest component in the
    // band survives to ~27 m from the eye and everything larger much further,
    // which brackets any hull by a wide margin — so where a boat samples the
    // CPU field, every weight here is exactly 1.0 and the two agree bit for bit.
    float lod = smoothstep(cell * ${OCEAN_LOD_CUT_SAMPLES.toFixed(1)}, cell * ${OCEAN_LOD_FULL_SAMPLES.toFixed(1)}, b.w);
    float amp = a.z * lod;
    float qa = b.z * lod;

    float theta = k * dot(dir, rest) + b.x * uWaveTime + b.y;
    float s = sin(theta);
    float c = cos(theta);

    displaced.xz += qa * dir * c;
    displaced.y += amp * s;

    float ak = amp * k;
    float qak = qa * k;

    dPdx += vec3(-qak * dir.x * dir.x * s, ak * dir.x * c, -qak * dir.y * dir.x * s);
    dPdz += vec3(-qak * dir.x * dir.y * s, ak * dir.y * c, -qak * dir.y * dir.y * s);

    jxx -= qak * dir.x * dir.x * s;
    jzz -= qak * dir.y * dir.y * s;
    jxz -= qak * dir.x * dir.y * s;
  }

  // cross(dPdz, dPdx), in that order, so a flat plane yields +Y.
  oNormal = normalize(cross(dPdz, dPdx));
  oJacobian = jxx * jzz - jxz * jxz;
  oHeight = displaced.y;
  return displaced;
}
`
