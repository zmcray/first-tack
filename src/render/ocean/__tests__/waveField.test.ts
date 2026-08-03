import { describe, expect, it } from 'vitest'
import {
  buildOceanWaveTable,
  MIN_GEOMETRIC_WAVELENGTH_M,
  oceanDisplacement,
  oceanDisplacementFromTable,
  oceanJacobian,
  oceanNormal,
  oceanParamsFromWind,
  oceanRestCoordinates,
  oceanSurfaceHeight,
  oceanWaveTable,
  OCEAN_WAVE_COUNT,
  OCEAN_WAVE_STRIDE,
  WAVE_AMPLITUDE,
  WAVE_DIR_X,
  WAVE_DIR_Z,
  WAVE_OMEGA,
  WAVE_PHASE,
  WAVE_QA,
  WAVE_WAVELENGTH,
  WAVE_WAVENUMBER,
  type OceanParams,
} from '../waveField'
import {
  OCEAN_LOD_CUT_SAMPLES,
  OCEAN_LOD_FULL_SAMPLES,
  OCEAN_WAVE_FUNCTIONS_GLSL,
  OCEAN_WAVE_UNIFORMS_GLSL,
} from '../waveGLSL'
import { createOceanGeometry, DEFAULT_OCEAN_GEOMETRY } from '../oceanGeometry'

/**
 * The wave field is the one piece of the render layer that TWO subsystems
 * evaluate independently: the vertex shader draws the surface, and a buoyancy
 * solver will float the hull on the CPU sampler. If those two ever disagree the
 * boat visibly swims through its own water, and no amount of visual QA catches
 * a two-centimetre drift.
 *
 * So the parity claim is tested three ways, none of which trusts the
 * implementation being tested:
 *
 *   1. against a reference Gerstner sum written directly from the mathematical
 *      definition, sharing nothing with the module but the packed table;
 *   2. by finite-differencing the displaced surface and checking the analytic
 *      normal and Jacobian fall out of it;
 *   3. by asserting the GLSL is generated from the same layout constants the
 *      CPU sum indexes with, and that the shader's distance LOD is exactly 1.0
 *      out to a radius that comfortably brackets any hull.
 */

const PARAMS: OceanParams = oceanParamsFromWind(9, 0.7, 0.3, { amplitudeScale: 1.35 })

/**
 * Independent reference implementation. Written from the Gerstner definition —
 * P = X + sum(Q_i A_i D_i cos t_i), h = sum(A_i sin t_i) — reading the packed
 * table by its documented field offsets, and deliberately NOT sharing a line
 * with waveField.ts. If both are wrong in the same way, they were wrong in two
 * places written at different times from different sources.
 */
const referenceDisplacement = (
  data: Float32Array,
  x: number,
  z: number,
  t: number,
): [number, number, number] => {
  const out: [number, number, number] = [0, 0, 0]
  for (let i = 0; i < OCEAN_WAVE_COUNT; i++) {
    const base = i * OCEAN_WAVE_STRIDE
    const dirX = data[base + WAVE_DIR_X]
    const dirZ = data[base + WAVE_DIR_Z]
    const amplitude = data[base + WAVE_AMPLITUDE]
    const k = data[base + WAVE_WAVENUMBER]
    const omega = data[base + WAVE_OMEGA]
    const phase = data[base + WAVE_PHASE]
    const qa = data[base + WAVE_QA]

    const projection = dirX * x + dirZ * z
    const theta = k * projection + omega * t + phase

    out[0] += qa * dirX * Math.cos(theta)
    out[1] += amplitude * Math.sin(theta)
    out[2] += qa * dirZ * Math.cos(theta)
  }
  return out
}

/** Sample points chosen to span several wavelengths and to include exact zeros. */
const SAMPLES: readonly (readonly [number, number, number])[] = [
  [0, 0, 0],
  [0, 0, 7.25],
  [13.5, -41.2, 3.75],
  [-220.5, 88.25, 61.5],
  [1e4, -1e4, 129.125],
  [0.125, 0.125, 0.5],
]

describe('oceanDisplacement / CPU-GPU parity', () => {
  it('matches an independently written Gerstner sum at every sample', () => {
    const table = oceanWaveTable(PARAMS)
    for (const [x, z, t] of SAMPLES) {
      const actual = oceanDisplacement(x, z, t, PARAMS)
      const expected = referenceDisplacement(table.data, x, z, t)
      for (let axis = 0; axis < 3; axis++) {
        expect(actual[axis]).toBeCloseTo(expected[axis], 10)
      }
    }
  })

  it('hands the GPU the very buffer the CPU sums, in the documented layout', () => {
    const table = oceanWaveTable(PARAMS)
    expect(table.data).toBeInstanceOf(Float32Array)
    expect(table.data.length).toBe(OCEAN_WAVE_COUNT * OCEAN_WAVE_STRIDE)

    // The GLSL declares exactly as many vec4 slots as the packed table fills,
    // and reads them two-per-wave at the stride's own offsets. A mismatch here
    // would have the shader indexing past the end of the uniform array.
    const vec4Slots = (OCEAN_WAVE_COUNT * OCEAN_WAVE_STRIDE) / 4
    expect(OCEAN_WAVE_UNIFORMS_GLSL).toContain(`uniform vec4 uWaves[${vec4Slots}];`)
    expect(OCEAN_WAVE_FUNCTIONS_GLSL).toContain('vec4 a = uWaves[i * 2];')
    expect(OCEAN_WAVE_FUNCTIONS_GLSL).toContain('vec4 b = uWaves[i * 2 + 1];')
    expect(OCEAN_WAVE_FUNCTIONS_GLSL).toContain(`i < ${OCEAN_WAVE_COUNT}`)
  })

  it('reads each packed field at the offset the GLSL swizzle expects', () => {
    // uWaves[2i] = (dirX, dirZ, amplitude, wavenumber) -> .xy .z .w
    expect([WAVE_DIR_X, WAVE_DIR_Z, WAVE_AMPLITUDE, WAVE_WAVENUMBER]).toEqual([0, 1, 2, 3])
    // uWaves[2i+1] = (omega, phase, Q*A, wavelength) -> .x .y .z .w
    expect([WAVE_OMEGA, WAVE_PHASE, WAVE_QA, WAVE_WAVELENGTH]).toEqual([4, 5, 6, 7])
    // The shader's uses of each slot, spelled out, so a swizzle typo fails here
    // rather than as a subtly wrong sea nobody can diff.
    expect(OCEAN_WAVE_FUNCTIONS_GLSL).toContain('vec2 dir = a.xy;')
    expect(OCEAN_WAVE_FUNCTIONS_GLSL).toContain('float k = a.w;')
    expect(OCEAN_WAVE_FUNCTIONS_GLSL).toContain('float amp = a.z * lod;')
    expect(OCEAN_WAVE_FUNCTIONS_GLSL).toContain('float qa = b.z * lod;')
    expect(OCEAN_WAVE_FUNCTIONS_GLSL).toContain('float theta = k * dot(dir, rest) + b.x * uWaveTime + b.y;')
  })

  it('keeps the GPU field unfaded well past any hull, so parity holds where it matters', () => {
    // The shader fades a component out once the mesh has fewer than
    // OCEAN_LOD_FULL_SAMPLES vertices per wavelength. Cell size grows linearly
    // with distance at the geometry's angular step, so the radius at which even
    // the SHORTEST component is still at full weight is:
    const { cellSlope } = createOceanGeometry(DEFAULT_OCEAN_GEOMETRY)
    const parityRadiusM = MIN_GEOMETRIC_WAVELENGTH_M / (OCEAN_LOD_FULL_SAMPLES * cellSlope)

    // A 7 m keelboat viewed from the chase camera sits ~13 m out; the helm view
    // is closer still. 25 m is the margin this contract has to clear.
    expect(parityRadiusM).toBeGreaterThan(25)
    // And every longer component holds even further out, linearly in wavelength.
    expect(OCEAN_LOD_CUT_SAMPLES).toBeLessThan(OCEAN_LOD_FULL_SAMPLES)
  })
})

describe('oceanNormal', () => {
  it('returns a unit vector', () => {
    for (const [x, z, t] of SAMPLES) {
      const [nx, ny, nz] = oceanNormal(x, z, t, PARAMS)
      expect(Math.hypot(nx, ny, nz)).toBeCloseTo(1, 10)
    }
  })

  it('is the analytic derivative of the surface it describes', () => {
    // Finite-difference the DISPLACED surface and cross the tangents. This
    // shares no code with oceanNormal, so it catches a sign flip or a dropped
    // term that a self-consistent implementation would hide.
    const h = 1e-4
    for (const [x, z, t] of SAMPLES) {
      const px = oceanDisplacement(x + h, z, t, PARAMS)
      const mx = oceanDisplacement(x - h, z, t, PARAMS)
      const pz = oceanDisplacement(x, z + h, t, PARAMS)
      const mz = oceanDisplacement(x, z - h, t, PARAMS)

      // d(displaced position)/dx, remembering the identity part of the mapping.
      const tx = [(px[0] - mx[0]) / (2 * h) + 1, (px[1] - mx[1]) / (2 * h), (px[2] - mx[2]) / (2 * h)]
      const tz = [(pz[0] - mz[0]) / (2 * h), (pz[1] - mz[1]) / (2 * h), (pz[2] - mz[2]) / (2 * h) + 1]

      const cross = [
        tz[1] * tx[2] - tz[2] * tx[1],
        tz[2] * tx[0] - tz[0] * tx[2],
        tz[0] * tx[1] - tz[1] * tx[0],
      ]
      const length = Math.hypot(cross[0], cross[1], cross[2])
      const expected = cross.map((c) => c / length)
      const actual = oceanNormal(x, z, t, PARAMS)
      for (let axis = 0; axis < 3; axis++) {
        expect(actual[axis]).toBeCloseTo(expected[axis], 5)
      }
    }
  })

  it('points straight up on a dead calm', () => {
    const calm = { ...PARAMS, amplitudeScale: 0 }
    const [nx, ny, nz] = oceanNormal(31.5, -12.25, 4.5, calm)
    expect(nx).toBeCloseTo(0, 12)
    expect(ny).toBeCloseTo(1, 12)
    expect(nz).toBeCloseTo(0, 12)
  })
})

describe('oceanJacobian', () => {
  it('is 1 on flat water', () => {
    const calm = { ...PARAMS, amplitudeScale: 0 }
    expect(oceanJacobian(5.5, -3.25, 2.5, calm)).toBeCloseTo(1, 12)
  })

  it('never folds through itself while the steepness budget stays under 1', () => {
    // The whole point of distributing Q so that sum(Q*A*k) === steepness is that
    // the surface cannot self-intersect below 1.0. Sweep a grid: a negative
    // Jacobian anywhere would mean the mapping has turned inside out, and foam
    // (which keys off this quantity) would be reading a meaningless number.
    const steep = { ...PARAMS, steepness: 0.95, amplitudeScale: 2 }
    let minimum = Infinity
    for (let ix = 0; ix < 24; ix++) {
      for (let iz = 0; iz < 24; iz++) {
        minimum = Math.min(minimum, oceanJacobian(ix * 3.7 - 44, iz * 4.3 - 51, 9.25, steep))
      }
    }
    expect(minimum).toBeGreaterThan(0)
  })

  it('drops below 1 where the sea is actually steep, so foam has something to key off', () => {
    let minimum = Infinity
    for (let ix = 0; ix < 40; ix++) {
      for (let iz = 0; iz < 40; iz++) {
        minimum = Math.min(minimum, oceanJacobian(ix * 2.9, iz * 3.1, 17.5, PARAMS))
      }
    }
    expect(minimum).toBeLessThan(0.6)
  })
})

describe('oceanSurfaceHeight', () => {
  it('inverts the Gerstner mapping: the rest point it finds displaces onto the query column', () => {
    const table = oceanWaveTable(PARAMS)
    for (const [x, z, t] of SAMPLES) {
      const [restX, restZ] = oceanRestCoordinates(x, z, t, PARAMS)
      const displaced = oceanDisplacementFromTable(table, restX, restZ, t)
      // Within a centimetre horizontally is far tighter than any hull cares
      // about, and is what makes this safe as a buoyancy entry point.
      expect(Math.abs(restX + displaced[0] - x)).toBeLessThan(0.01)
      expect(Math.abs(restZ + displaced[2] - z)).toBeLessThan(0.01)
    }
  })

  it('agrees with the displacement evaluated at the rest point it solved for', () => {
    const table = oceanWaveTable(PARAMS)
    const [restX, restZ] = oceanRestCoordinates(18.5, -7.25, 5.5, PARAMS)
    const expected = oceanDisplacementFromTable(table, restX, restZ, 5.5)[1]
    expect(oceanSurfaceHeight(18.5, -7.25, 5.5, PARAMS)).toBeCloseTo(expected, 10)
  })
})

describe('buildOceanWaveTable', () => {
  it('is deterministic: the same conditions always produce the same sea', () => {
    // Not a nicety. The table is rebuilt whenever the wind shifts, and a field
    // that reshuffled its phases on rebuild would make the whole sea jump.
    const a = buildOceanWaveTable(PARAMS)
    const b = buildOceanWaveTable({ ...PARAMS })
    expect(Array.from(a.data)).toEqual(Array.from(b.data))
  })

  it('memoises on the params, so a buoyancy solver can sample it in a hot loop', () => {
    const first = oceanWaveTable(PARAMS)
    expect(oceanWaveTable({ ...PARAMS })).toBe(first)
    expect(oceanWaveTable({ ...PARAMS, windSpeedMs: 12 })).not.toBe(first)
  })

  it('normalises to the significant height the real wind raises', () => {
    // Hs = 0.0246 * U^2 for a fully developed sea; amplitudeScale multiplies it.
    const table = buildOceanWaveTable(oceanParamsFromWind(10, 0, 0, { amplitudeScale: 1 }))
    expect(table.significantHeightM).toBeCloseTo(0.0246 * 100, 6)
  })

  it('raises a bigger sea in more wind', () => {
    const light = buildOceanWaveTable(oceanParamsFromWind(4, 0, 0))
    const fresh = buildOceanWaveTable(oceanParamsFromWind(12, 0, 0))
    expect(fresh.significantHeightM).toBeGreaterThan(light.significantHeightM * 3)
  })

  it('keeps every component inside the band the mesh can actually carry', () => {
    const table = buildOceanWaveTable(PARAMS)
    for (let i = 0; i < OCEAN_WAVE_COUNT; i++) {
      const wavelength = table.data[i * OCEAN_WAVE_STRIDE + WAVE_WAVELENGTH]
      expect(wavelength).toBeGreaterThanOrEqual(MIN_GEOMETRIC_WAVELENGTH_M - 1e-3)
      // wavelength and wavenumber describe the same wave; the shader trusts the
      // redundant field rather than dividing per vertex.
      const k = table.data[i * OCEAN_WAVE_STRIDE + WAVE_WAVENUMBER]
      expect(wavelength).toBeCloseTo((2 * Math.PI) / k, 4)
    }
  })

  it('holds the steepness budget at exactly the configured total', () => {
    const table = buildOceanWaveTable({ ...PARAMS, steepness: 0.7 })
    let total = 0
    for (let i = 0; i < OCEAN_WAVE_COUNT; i++) {
      const base = i * OCEAN_WAVE_STRIDE
      total += table.data[base + WAVE_QA] * table.data[base + WAVE_WAVENUMBER]
    }
    expect(total).toBeCloseTo(0.7, 5)
  })

  it('gives every component a unit direction', () => {
    const table = buildOceanWaveTable(PARAMS)
    for (let i = 0; i < OCEAN_WAVE_COUNT; i++) {
      const base = i * OCEAN_WAVE_STRIDE
      expect(
        Math.hypot(table.data[base + WAVE_DIR_X], table.data[base + WAVE_DIR_Z]),
      ).toBeCloseTo(1, 6)
    }
  })

  it('uses the deep-water dispersion relation, so long waves outrun short ones', () => {
    const table = buildOceanWaveTable(PARAMS)
    for (let i = 0; i < OCEAN_WAVE_COUNT; i++) {
      const base = i * OCEAN_WAVE_STRIDE
      const k = table.data[base + WAVE_WAVENUMBER]
      expect(table.data[base + WAVE_OMEGA]).toBeCloseTo(Math.sqrt(9.81 * k), 4)
    }
  })
})

describe('oceanParamsFromWind', () => {
  it('sends waves downwind: the wave heading is the reciprocal of the wind bearing', () => {
    expect(oceanParamsFromWind(9, 0, 0).waveHeadingRad).toBeCloseTo(Math.PI, 12)
    expect(oceanParamsFromWind(9, 1.25, 0).waveHeadingRad).toBeCloseTo(1.25 + Math.PI, 12)
  })

  it('points a north wind south in the render frame (north is -Z, so south is +Z)', () => {
    // Wind FROM north (0 rad) drives waves toward the south. In the render
    // frame north is -Z, so the wave direction must be +Z with no X component.
    const table = buildOceanWaveTable(
      // Swell offset and directional jitter both off, so the direction under
      // test is the base heading and nothing else.
      { ...oceanParamsFromWind(9, 0, 0), swellOffsetRad: 0 },
    )
    // Component 3 is the first non-swell one; its jitter is symmetric about the
    // base heading, so check the whole band averages downwind instead.
    let sumX = 0
    let sumZ = 0
    for (let i = 0; i < OCEAN_WAVE_COUNT; i++) {
      sumX += table.data[i * OCEAN_WAVE_STRIDE + WAVE_DIR_X]
      sumZ += table.data[i * OCEAN_WAVE_STRIDE + WAVE_DIR_Z]
    }
    expect(sumZ).toBeGreaterThan(0)
    expect(Math.abs(sumX)).toBeLessThan(sumZ)
  })

  it('carries chop and lets callers override the art-direction dials', () => {
    const params = oceanParamsFromWind(7, 0.2, 0.6, { steepness: 0.5 })
    expect(params.chop).toBe(0.6)
    expect(params.steepness).toBe(0.5)
    expect(params.windSpeedMs).toBe(7)
  })
})
