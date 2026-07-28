import { describe, expect, it } from 'vitest'
import { oceanJacobian, oceanParamsFromWind } from '../../ocean'
import { createFoamTexture } from '../../ocean/oceanTextures'
import { RENDER_PARAMS } from '../../renderParams'

/**
 * Guards against the bug this module was written to fix, which was invisible in
 * every screenshot for exactly the reason it was worth catching: the ocean's
 * whitecaps were DEAD CODE.
 *
 * The fold mask was `smoothstep(0.10, 0.00, jacobian)` against a wave field
 * whose Jacobian bottoms out around 0.52 — so the mask evaluated to zero at
 * every point of the sea, every frame, and the only white on the water was the
 * top percentile of the foam texture leaking through the no-foam end of its own
 * dissolve. It looked like sparse whitecaps. It was noise.
 *
 * Two things had to be true for that to go unnoticed, and both are asserted
 * here: the threshold has to sit inside the range the field actually realises,
 * and the foam texture's channels have to span enough of their byte range for a
 * threshold to have anything to bite on. Either alone is a silent failure.
 */

const WATER = RENDER_PARAMS.water

const params = oceanParamsFromWind(9, 0, 0, {
  amplitudeScale: WATER.amplitudeScale,
  peakWavelengthScale: WATER.peakWavelengthScale,
  steepness: WATER.steepness,
  swellOffsetRad: WATER.swellOffsetRad,
  swellBoost: WATER.swellBoost,
})

/** Sorted Jacobian samples over a patch of sea large enough to hold the swell. */
const jacobianSamples = (): number[] => {
  const values: number[] = []
  for (let i = 0; i < 160; i++) {
    for (let j = 0; j < 160; j++) {
      values.push(oceanJacobian(i * 0.9, j * 0.9, 12.3, params))
    }
  }
  return values.sort((a, b) => a - b)
}

const percentile = (sorted: readonly number[], f: number): number =>
  sorted[Math.floor(f * (sorted.length - 1))]

describe('whitecap coverage', () => {
  const sorted = jacobianSamples()

  it('the wave field never actually reaches a cusp', () => {
    // The steepness budget is spread over twenty components pointing in
    // different directions, so they essentially never crest together. This is
    // the fact that made the old threshold unreachable, and it is worth pinning:
    // if a future retune of the spectrum moves this floor, the foam threshold
    // has to move with it or the whitecaps go out again.
    //
    // The upper bound moved 0.65 -> 0.75 when the venue became Biscayne Bay.
    // That is the point of this test firing, not a reason to weaken it: a
    // shallow, fetch-limited, island-sheltered bay physically cannot build the
    // steep sea the old bound assumed, so the folding floor rises and the foam
    // threshold has to follow it up (0.80 -> 0.845) or the whitecaps go out
    // again — which is exactly the failure this file was written to catch.
    expect(percentile(sorted, 0)).toBeGreaterThan(0.4)
    expect(percentile(sorted, 0)).toBeLessThan(0.75)
  })

  it('the foam threshold lies inside the range the field realises', () => {
    // Above the floor, so foam is reachable at all; below the median, so it is
    // not everywhere. This single assertion is the whole regression guard.
    expect(WATER.foamThreshold).toBeGreaterThan(percentile(sorted, 0))
    expect(WATER.foamThreshold).toBeLessThan(percentile(sorted, 0.5))
  })

  it('produces whitecaps on a few percent of the surface, not none and not half', () => {
    // Real whitecap coverage at 9 m/s is a few percent, and the texture dissolve
    // trims what the mask allows further still — so this counts the water where
    // foam is POSSIBLE, and wants it in the single digits.
    const ramped = sorted.filter((j) => j < WATER.foamThreshold).length / sorted.length
    expect(ramped).toBeGreaterThan(0.01)
    expect(ramped).toBeLessThan(0.25)

    const full = sorted.filter((j) => j < WATER.foamThreshold - WATER.foamSoftness).length
    expect(full / sorted.length).toBeGreaterThan(0)
    expect(full / sorted.length).toBeLessThan(0.05)
  })

  it('the ramp is wide enough to be a patch rather than a decal', () => {
    // A ramp narrower than the spread between neighbouring percentiles turns
    // foam into a hard-edged stencil of the Jacobian contour.
    const spread = percentile(sorted, 0.1) - percentile(sorted, 0.01)
    expect(WATER.foamSoftness).toBeGreaterThan(spread * 0.5)
  })
})

describe('foam texture', () => {
  const texture = createFoamTexture(256)
  const data = texture.image.data as Uint8Array

  const channel = (c: number): number[] => {
    const values: number[] = []
    for (let i = c; i < data.length; i += 4) values.push(data[i] / 255)
    return values.sort((a, b) => a - b)
  }

  it('spans its byte range on every channel a threshold is applied to', () => {
    // Both failure directions are silent. A channel crammed into the bottom of
    // the range can never punch through the shader's no-foam cut, so foam simply
    // never appears; one crammed into the top punches through everywhere, so
    // open water gets dusted with confetti. Both were hit while building this.
    for (const c of [0, 1, 2]) {
      const values = channel(c)
      expect(percentile(values, 0.05)).toBeLessThan(0.35)
      expect(percentile(values, 0.95)).toBeGreaterThan(0.6)
      expect(percentile(values, 0.5)).toBeGreaterThan(0.1)
      expect(percentile(values, 0.5)).toBeLessThan(0.9)
    }
  })

  it('leaves real gaps between the bubble clumps', () => {
    // Cellular noise is the whole point: foam is a raft of bubbles with torn
    // holes between the clumps, and if the mass channel has no near-zero
    // population it has become a haze rather than a granular field.
    const mass = channel(0)
    expect(percentile(mass, 0.15)).toBeLessThan(0.12)
  })

  it('tiles seamlessly, since it is repeated across kilometres of water', () => {
    // A lattice that does not wrap puts a visible seam on every tile boundary,
    // and at this world scale that is a grid drawn across the whole sea.
    //
    // Compared statistically rather than texel by texel. The finest cellular
    // octave is only a handful of texels across, so any single neighbouring pair
    // can differ by a lot; what proves periodicity is that the step ACROSS the
    // wrap is no bigger on average than an ordinary step inside the tile.
    const size = 256
    const at = (x: number, y: number, c: number): number => data[(y * size + x) * 4 + c]
    for (const c of [0, 1, 2, 3]) {
      let wrap = 0
      let inner = 0
      for (let y = 0; y < size; y++) {
        wrap += Math.abs(at(0, y, c) - at(size - 1, y, c))
        inner += Math.abs(at(size >> 1, y, c) - at((size >> 1) - 1, y, c))
      }
      expect(wrap / size).toBeLessThanOrEqual((inner / size) * 1.6 + 2)
    }
  })
})
