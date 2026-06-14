import { describe, expect, it } from 'vitest'
import { NO_GO_HALF_ANGLE_RAD, toRad } from '../../sim'
import { BOOM_MAX_RAD, BOOM_MIN_RAD, boomAngleForTrim, boomSideForWind, sailState } from '../trim'

describe('boomAngleForTrim', () => {
  it('eases to the max boom angle at trim 0 and sheets to the min at trim 1', () => {
    expect(boomAngleForTrim(0)).toBeCloseTo(BOOM_MAX_RAD, 9)
    expect(boomAngleForTrim(1)).toBeCloseTo(BOOM_MIN_RAD, 9)
  })
  it('moves monotonically inward as trim increases', () => {
    expect(boomAngleForTrim(0.25)).toBeGreaterThan(boomAngleForTrim(0.75))
  })
  it('clamps trim outside [0, 1]', () => {
    expect(boomAngleForTrim(-1)).toBeCloseTo(BOOM_MAX_RAD, 9)
    expect(boomAngleForTrim(2)).toBeCloseTo(BOOM_MIN_RAD, 9)
  })
})

describe('sailState (teaching model)', () => {
  it('luffs head-to-wind (inside the no-go zone) no matter the trim — reuses the sim no-go angle', () => {
    const inIrons = NO_GO_HALF_ANGLE_RAD / 2
    expect(sailState(inIrons, 0)).toBe('luffing')
    expect(sailState(inIrons, 1)).toBe('luffing') // even sheeted hard
  })
  it('luffs on a beam reach when fully eased, draws when trimmed in', () => {
    const beam = toRad(90)
    expect(sailState(beam, 0)).toBe('luffing') // boom way out, past the wind
    expect(sailState(beam, 1)).toBe('attached') // sheeted in, drawing
  })
  it('flips from luffing to attached across the modeled trim threshold (~0.15 on a beam reach)', () => {
    const beam = toRad(90)
    // boom eases to 78deg at trim 0.15 (wind 90 - 12deg grace); luffs below, draws above.
    expect(sailState(beam, 0.14)).toBe('luffing')
    expect(sailState(beam, 0.16)).toBe('attached')
  })
  it('is symmetric for port vs starboard wind (sign-independent)', () => {
    expect(sailState(toRad(100), 0.3)).toBe(sailState(toRad(-100), 0.3))
  })
  it('treats the sim no-go half-angle as the in-irons boundary', () => {
    const justInside = NO_GO_HALF_ANGLE_RAD - toRad(1)
    const justOutside = NO_GO_HALF_ANGLE_RAD + toRad(1)
    expect(sailState(justInside, 1)).toBe('luffing') // still in irons at any trim
    expect(sailState(justOutside, 1)).toBe('attached') // out of irons, sheeted hard → draws
  })
  it('guards non-finite inputs (a malformed lesson prop must not poison the render)', () => {
    expect(Number.isFinite(boomAngleForTrim(NaN))).toBe(true)
    expect(sailState(NaN, 0.5)).toBe('luffing')
    expect(sailState(Infinity, 0.5)).toBe('luffing')
  })
})

describe('boomSideForWind', () => {
  it('swings the boom to leeward (port for starboard wind, starboard for port wind)', () => {
    expect(boomSideForWind(toRad(90))).toBe(-1) // wind from starboard → boom to port
    expect(boomSideForWind(toRad(-90))).toBe(1) // wind from port → boom to starboard
  })
  it('centers the boom in irons (no leeward side head-to-wind)', () => {
    expect(boomSideForWind(0)).toBe(0)
    expect(boomSideForWind(NO_GO_HALF_ANGLE_RAD / 2)).toBe(0)
  })
  it('guards non-finite wind angles', () => {
    expect(boomSideForWind(NaN)).toBe(0)
  })
})
