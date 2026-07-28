import { describe, expect, it } from 'vitest'
import { RENDER_PARAMS } from '../../renderParams'
import { skyRadiance, sunDirection, sunTransmittance } from '../atmosphereModel'

/**
 * The scattering model is the one piece of the atmosphere that CAN be asserted
 * headlessly: it is pure arithmetic, and every colour in the render layer — the
 * key light, the hemisphere fill, the distance haze, the cloud ambient — is
 * derived from it. These tests pin the *relationships* that make the frame read
 * as air (sun side warmer than the far side, horizon warmer than zenith, a low
 * sun redder than a high one) rather than any specific tuned value, so a
 * re-tune of the constants stays free while a sign error or a broken integral
 * fails loudly.
 */

const SUN = sunDirection(RENDER_PARAMS.sky.sunElevationDeg, RENDER_PARAMS.sky.sunAzimuthDeg)

/** Horizon direction, in the sun's azimuth, just above the waterline. */
const horizon = (sign: number): [number, number, number] => {
  const len = Math.hypot(SUN[0], SUN[2])
  return [(sign * SUN[0]) / len, 0.03, (sign * SUN[2]) / len]
}

describe('sunDirection', () => {
  it('puts azimuth 0 due north, which is three -Z (frameAdapter convention)', () => {
    const [x, y, z] = sunDirection(0, 0)
    expect(x).toBeCloseTo(0, 6)
    expect(y).toBeCloseTo(0, 6)
    expect(z).toBeCloseTo(-1, 6)
  })

  it('advances clockwise: azimuth 90 is due east, which is three +X', () => {
    const [x, , z] = sunDirection(0, 90)
    expect(x).toBeCloseTo(1, 6)
    expect(z).toBeCloseTo(0, 6)
  })

  it('returns a unit vector at any elevation', () => {
    for (const el of [-10, 0, 11, 45, 89]) {
      const d = sunDirection(el, 33)
      expect(Math.hypot(d[0], d[1], d[2])).toBeCloseTo(1, 9)
    }
  })
})

describe('skyRadiance', () => {
  it('is brighter and warmer toward the sun than away from it', () => {
    const toward = skyRadiance(horizon(1), SUN)
    const away = skyRadiance(horizon(-1), SUN)
    // Brighter overall...
    expect(toward[0] + toward[1] + toward[2]).toBeGreaterThan(away[0] + away[1] + away[2])
    // ...and relatively warmer, which is what the directional haze trades on.
    expect(toward[0] / toward[2]).toBeGreaterThan(away[0] / away[2])
  })

  it('leaves the zenith bluer than the horizon', () => {
    const zenith = skyRadiance([0, 1, 0], SUN)
    const edge = skyRadiance(horizon(-1), SUN)
    expect(zenith[2] / zenith[0]).toBeGreaterThan(edge[2] / edge[0])
  })

  it('returns HDR radiance, not display-referred colour', () => {
    // The whole pipeline depends on this: bloom thresholds and the ACES curve
    // downstream are calibrated against real radiance. A model that quietly
    // clamped to 1 would silently flatten every highlight in the scene.
    const toward = skyRadiance(horizon(1), SUN)
    expect(Math.max(...toward)).toBeGreaterThan(1)
  })

  it('is finite everywhere, including straight down', () => {
    for (const dir of [[0, 1, 0], [0, -1, 0], [1, 0, 0], horizon(1)] as const) {
      for (const v of skyRadiance(dir as [number, number, number], SUN)) {
        expect(Number.isFinite(v)).toBe(true)
        expect(v).toBeGreaterThanOrEqual(0)
      }
    }
  })
})

describe('sunTransmittance', () => {
  it('reddens as the sun drops: a low sun loses blue faster than red', () => {
    const low = sunTransmittance(sunDirection(5, 0))
    const high = sunTransmittance(sunDirection(60, 0))
    expect(low[0] / low[2]).toBeGreaterThan(high[0] / high[2])
  })

  it('never exceeds unity — it is a surviving fraction, not a gain', () => {
    for (const el of [2, 11, 45, 89]) {
      for (const v of sunTransmittance(sunDirection(el, 0))) {
        expect(v).toBeGreaterThan(0)
        expect(v).toBeLessThanOrEqual(1)
      }
    }
  })

  it('keeps the configured sun bright enough to key the scene', () => {
    // A guard on the staging, not the physics: if a future tune drops the sun so
    // low that less than a fifth of the red channel survives, the boat is lit by
    // a candle and every other dial in renderParams is fighting it.
    const t = sunTransmittance(SUN)
    expect(t[0]).toBeGreaterThan(0.2)
  })
})
