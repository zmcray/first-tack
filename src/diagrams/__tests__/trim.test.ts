import { describe, expect, it } from 'vitest'
import { NO_GO_HALF_ANGLE_RAD, toRad } from '../../sim'
import { BOOM_MAX_RAD, BOOM_MIN_RAD, boomAngleForTrim, sailState } from '../trim'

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
  it('has a trim threshold where it flips from luffing to attached', () => {
    const beam = toRad(90)
    expect(sailState(beam, 0.1)).toBe('luffing')
    expect(sailState(beam, 0.6)).toBe('attached')
  })
  it('is symmetric for port vs starboard wind (sign-independent)', () => {
    expect(sailState(toRad(100), 0.3)).toBe(sailState(toRad(-100), 0.3))
  })
})
