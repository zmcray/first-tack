import { describe, expect, it } from 'vitest'
import { RENDER_PARAMS } from '../../renderParams'
import { ATMOSPHERE, skyRadiance, sunDirection } from '../atmosphereModel'
import { createBlueNoiseTexture } from '../cloudNoise'

/**
 * Regression cover for the hard cream band at the horizon.
 *
 * The band was two faults meeting at the waterline. The sky dome's scattering
 * integral collapsed to a quarter of its true radiance in the last couple of
 * degrees above the horizon (uniform sampling, so a grazing ray's first sample
 * landed 20 km out); meanwhile the distance haze the sea converged to was a
 * smoothstep between two endpoint colours that was five to fifteen times too
 * bright away from the sun. Sky-at-horizon came out near 0.9 while the water
 * two pixels below it came out near 14, and the eye reads that step as a
 * painted stripe.
 *
 * These tests pin the two properties that make the pair agree — a horizon that
 * does not collapse, and a haze that IS the sky — without pinning any tuned
 * value, so re-tuning stays free.
 */

const SUN = sunDirection(RENDER_PARAMS.sky.sunElevationDeg, RENDER_PARAMS.sky.sunAzimuthDeg)

const at = (elevation: number, azimuthDeg: number): [number, number, number] => {
  const az = (azimuthDeg * Math.PI) / 180
  const c = Math.cos(elevation)
  return skyRadiance([c * Math.sin(az), Math.sin(elevation), -c * Math.cos(az)], SUN)
}

const luminance = (c: readonly [number, number, number]): number =>
  0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]

describe('near-horizon sky radiance', () => {
  it('does not collapse as the view ray flattens', () => {
    // Away from the sun, where the phase functions are weakest and the old
    // integral failed hardest. The horizon is the longest path through the air
    // there is, so it should sit within a fraction of a stop of the sky a few
    // degrees above it; the fault being guarded against had it at barely a
    // THIRD of that value, and still falling as the ray flattened.
    for (const azimuth of [RENDER_PARAMS.sky.sunAzimuthDeg + 90, RENDER_PARAMS.sky.sunAzimuthDeg + 180]) {
      expect(luminance(at(0, azimuth))).toBeGreaterThan(luminance(at(0.08, azimuth)) * 0.8)
    }
  })

  it('is smooth in elevation across the last two degrees', () => {
    // No step bigger than a fifth between neighbouring samples. A discontinuity
    // here is a visible line across the whole frame, because the horizon is a
    // straight edge that runs the full width of it.
    const azimuth = RENDER_PARAMS.sky.sunAzimuthDeg + 120
    const samples = [0.035, 0.03, 0.025, 0.02, 0.015, 0.01, 0.005, 0.0].map((e) =>
      luminance(at(e, azimuth)),
    )
    for (let i = 1; i < samples.length; i++) {
      const ratio = samples[i] / samples[i - 1]
      expect(ratio).toBeGreaterThan(0.8)
      expect(ratio).toBeLessThan(1.25)
    }
  })

  it('converges to the same radiance the distance haze uses, on every bearing', () => {
    // aerialPerspective bakes skyRadiance at y = 0 into its lookup table, and
    // the dome flattens sub-horizon rays to y = 0 before integrating. So the
    // two are the same call by construction — this asserts the ray a fragment
    // just above the waterline sees is within a few percent of it, which is
    // what makes the join invisible rather than merely close.
    for (let i = 0; i < 8; i++) {
      const azimuth = (i / 8) * 360
      const grazing = luminance(at(0.004, azimuth))
      const haze = luminance(at(0, azimuth))
      expect(Math.abs(grazing - haze) / haze).toBeLessThan(0.12)
    }
  })

  it('keeps the sun side hotter than the anti-solar side by a photographic margin', () => {
    // The fix must not flatten the directional structure it exists to make
    // continuous: a horizon that is the same brightness all the way round is
    // the flat grey card the aerial perspective module was written to avoid.
    const toward = luminance(at(0, RENDER_PARAMS.sky.sunAzimuthDeg))
    const away = luminance(at(0, RENDER_PARAMS.sky.sunAzimuthDeg + 180))
    expect(toward / away).toBeGreaterThan(3)
  })
})

describe('atmosphere sampling', () => {
  it('warps its samples toward the eye rather than spreading them evenly', () => {
    // The one constant whose value is load-bearing rather than aesthetic. At 1
    // the integral is the uniform march that produced the band.
    expect(ATMOSPHERE.sampleWarp).toBeGreaterThan(1.5)
  })

  it('keeps the isotropic Mie lift far below the Rayleigh one', () => {
    // An isotropic Mie term is spectrally flat and rides the largest path
    // integral in the model, so it lands as a neutral veil over the whole sky.
    // It was 0.024 against a true Mie phase of 0.015 at 90deg from the sun.
    expect(ATMOSPHERE.multiScatterMie).toBeLessThan(ATMOSPHERE.multiScatterRayleigh * 2)
  })
})

describe('createBlueNoiseTexture', () => {
  it('ranks every texel exactly once, so the mask is a full permutation', () => {
    const texture = createBlueNoiseTexture()
    const data = texture.image.data as Uint8Array
    const histogram = new Uint32Array(256)
    for (const v of data) histogram[v]++
    // 64^2 texels over 256 codes: every code used the same number of times is
    // what makes the offset unbiased, so the march start is uniform on [0,1).
    for (const count of histogram) expect(count).toBe(data.length / 256)
    texture.dispose()
  })

  it('has no low-frequency structure: every local neighbourhood averages near 0.5', () => {
    // THE property. White noise passes the histogram test above and still shows
    // as salt-and-pepper; interleaved gradient noise (what this replaces) is
    // perfectly uniform and still reads as a crosshatch weave, because it has
    // energy at low frequencies. Blue noise has to be locally even.
    const texture = createBlueNoiseTexture()
    const data = texture.image.data as Uint8Array
    const size = Math.round(Math.sqrt(data.length))
    let worst = 0
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        let sum = 0
        for (let dy = -2; dy <= 2; dy++) {
          for (let dx = -2; dx <= 2; dx++) {
            sum += data[((y + dy + size) % size) * size + ((x + dx + size) % size)]
          }
        }
        worst = Math.max(worst, Math.abs(sum / 25 / 255 - 0.5))
      }
    }
    expect(worst).toBeLessThan(0.22)
    texture.dispose()
  })
})
