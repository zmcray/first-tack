import { describe, expect, it } from 'vitest'
import { initialState } from '../../sim'
import {
  boatPose,
  headingToThreeYaw,
  heelToThreeRoll,
  simPositionToThree,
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

describe('boatPose', () => {
  it('bundles position, yaw, and roll in three conventions', () => {
    const state = initialState({ pos: { x: 2, y: 4 }, heading: HALF_PI, heel: 0.2 })
    const pose = boatPose(state)
    expect(pose.position).toEqual([2, 0, -4])
    expect(pose.yaw).toBeCloseTo(-HALF_PI, 12)
    expect(pose.roll).toBeCloseTo(-0.2, 12)
  })
})
