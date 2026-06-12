import { describe, expect, it } from 'vitest'
import { flatPlate, liftingFoil, SAIL_PROFILE } from '../foil'
import { toRad } from '../vec'

describe('flat-plate foil coefficients', () => {
  it('produces no force at zero angle of attack', () => {
    const { cl, cd } = flatPlate(0)
    expect(cl).toBe(0)
    expect(cd).toBe(0)
  })

  it('lift peaks at 45 degrees', () => {
    expect(flatPlate(toRad(45)).cl).toBeCloseTo(1, 10)
    expect(flatPlate(toRad(30)).cl).toBeLessThan(1)
    expect(flatPlate(toRad(60)).cl).toBeLessThan(1)
  })

  it('lift vanishes at 90 degrees while drag maxes out', () => {
    const { cl, cd } = flatPlate(toRad(90))
    expect(cl).toBeCloseTo(0, 10)
    expect(cd).toBeCloseTo(2, 10)
  })

  it('drag grows monotonically with angle of attack', () => {
    let prev = -1
    for (let deg = 0; deg <= 90; deg += 5) {
      const { cd } = flatPlate(toRad(deg))
      expect(cd).toBeGreaterThan(prev)
      prev = cd
    }
  })

  it('clamps beyond 90 degrees instead of going negative', () => {
    const at90 = flatPlate(toRad(90))
    const beyond = flatPlate(toRad(120))
    expect(beyond).toEqual(at90)
  })
})

describe('lifting foil (attached flow + stall blend)', () => {
  it('flies at L/D well above the flat plate below stall', () => {
    const sail = liftingFoil(toRad(20), SAIL_PROFILE)
    expect(sail.cl / sail.cd).toBeGreaterThan(4)
    const plate = flatPlate(toRad(20))
    expect(plate.cl / plate.cd).toBeLessThan(2 / 0.2) // sanity: plate is far worse
  })

  it('converges to the flat plate at 90 degrees, so running still works', () => {
    const deep = liftingFoil(toRad(90), SAIL_PROFILE)
    expect(deep.cl).toBeCloseTo(0, 10)
    expect(deep.cd).toBeCloseTo(2, 10)
  })

  it('stalling costs lift: post-stall cl falls below the attached peak', () => {
    const attached = liftingFoil(toRad(28), SAIL_PROFILE)
    const stalled = liftingFoil(toRad(60), SAIL_PROFILE)
    expect(stalled.cl).toBeLessThan(attached.cl)
  })
})
