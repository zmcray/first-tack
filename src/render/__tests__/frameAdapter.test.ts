import { describe, expect, it } from 'vitest'
import {
  apparentBowAngleToLocalYaw,
  headingToThreeYaw,
  heelToThreeRoll,
  simPositionToThree,
  windFromToThreeYaw,
} from '../frameAdapter'

const HALF_PI = Math.PI / 2

describe('simPositionToThree', () => {
  it('maps the origin to the three origin on the water plane', () => {
    const [x, y, z] = simPositionToThree({ x: 0, y: 0 })
    expect(x).toBeCloseTo(0, 12)
    expect(y).toBe(0)
    expect(z).toBeCloseTo(0, 12)
  })

  it('maps east (+X) to three +X', () => {
    expect(simPositionToThree({ x: 5, y: 0 })).toEqual([5, 0, 0])
  })

  it('maps north (+Y) to three -Z', () => {
    expect(simPositionToThree({ x: 0, y: 10 })).toEqual([0, 0, -10])
  })

  it('keeps the boat on the y=0 water plane', () => {
    expect(simPositionToThree({ x: -7, y: 3 })[1]).toBe(0)
  })
})

describe('headingToThreeYaw', () => {
  it('faces -Z (north) at heading 0', () => {
    expect(headingToThreeYaw(0)).toBeCloseTo(0, 12)
  })

  it('faces +X (east) at heading +pi/2', () => {
    // forward(-Z) rotated about +Y by -pi/2 lands on +X
    expect(headingToThreeYaw(HALF_PI)).toBeCloseTo(-HALF_PI, 12)
  })

  it('faces +Z (south) at heading pi', () => {
    expect(headingToThreeYaw(Math.PI)).toBeCloseTo(-Math.PI, 12)
  })

  it('faces -X (west) at heading -pi/2', () => {
    expect(headingToThreeYaw(-HALF_PI)).toBeCloseTo(HALF_PI, 12)
  })
})

describe('windFromToThreeYaw', () => {
  // The wind's FROM direction is a world compass azimuth (0 = from north,
  // + clockwise), exactly like boat heading, so it maps to a three yaw the
  // same way. Used to aim world-anchored cues (no-go wedge, true-wind arrow).
  it('aims toward -Z (north) when the wind is FROM the north', () => {
    expect(windFromToThreeYaw(0)).toBeCloseTo(0, 12)
  })

  it('aims toward +X (east) when the wind is FROM the east', () => {
    expect(windFromToThreeYaw(HALF_PI)).toBeCloseTo(-HALF_PI, 12)
  })

  it('aims toward +Z (south) when the wind is FROM the south', () => {
    expect(windFromToThreeYaw(Math.PI)).toBeCloseTo(-Math.PI, 12)
  })

  it('aims toward -X (west) when the wind is FROM the west', () => {
    expect(windFromToThreeYaw(-HALF_PI)).toBeCloseTo(HALF_PI, 12)
  })

  it('returns +0 for a zero input, never -0', () => {
    expect(Object.is(windFromToThreeYaw(0), 0)).toBe(true)
  })
})

describe('apparentBowAngleToLocalYaw', () => {
  // Bow-relative wind angle (+ = wind from starboard) for an arrow parented
  // UNDER the yaw group: it already carries heading, so this adds only the
  // bow-relative part. Local bow is -Z, starboard is +X.
  it('points at the bow (-Z) when the wind is dead ahead', () => {
    expect(apparentBowAngleToLocalYaw(0)).toBeCloseTo(0, 12)
  })

  it('swings toward starboard (+X) for wind from starboard (+angle)', () => {
    expect(apparentBowAngleToLocalYaw(HALF_PI)).toBeCloseTo(-HALF_PI, 12)
  })

  it('swings toward port (-X) for wind from port (-angle)', () => {
    expect(apparentBowAngleToLocalYaw(-HALF_PI)).toBeCloseTo(HALF_PI, 12)
  })

  it('returns +0 for a zero input, never -0', () => {
    expect(Object.is(apparentBowAngleToLocalYaw(0), 0)).toBe(true)
  })
})

describe('heelToThreeRoll', () => {
  it('is level at zero heel', () => {
    expect(heelToThreeRoll(0)).toBeCloseTo(0, 12)
  })

  it('drops the starboard rail for positive heel (roll negative)', () => {
    expect(heelToThreeRoll(0.3)).toBeCloseTo(-0.3, 12)
  })

  it('drops the port rail for negative heel (roll positive)', () => {
    expect(heelToThreeRoll(-0.3)).toBeCloseTo(0.3, 12)
  })
})

