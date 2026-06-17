import { describe, expect, it } from 'vitest'
import { tillerAngleDeg, TILLER_MAX_DEG } from '../hudFormat'

describe('tillerAngleDeg', () => {
  it('is centered (0) for a centered rudder', () => {
    expect(tillerAngleDeg(0)).toBe(0)
  })

  it('swings OPPOSITE the turn: +rudder (starboard helm) sends the head to port', () => {
    // Starboard helm bears the bow off to starboard; the tiller is pushed to
    // port. In screen space (positive rotate = clockwise = head to the right),
    // port is a NEGATIVE rotation.
    expect(tillerAngleDeg(1)).toBe(-TILLER_MAX_DEG)
    // ...and port helm sends the head to starboard (positive rotation).
    expect(tillerAngleDeg(-1)).toBe(TILLER_MAX_DEG)
  })

  it('scales linearly with helm', () => {
    expect(tillerAngleDeg(0.5)).toBe(-TILLER_MAX_DEG / 2)
    expect(tillerAngleDeg(-0.5)).toBe(TILLER_MAX_DEG / 2)
  })

  it('clamps out-of-range input to the full swing', () => {
    expect(tillerAngleDeg(2)).toBe(-TILLER_MAX_DEG)
    expect(tillerAngleDeg(-2)).toBe(TILLER_MAX_DEG)
  })

  it('collapses to centered for non-finite input (never emits rotate(NaN))', () => {
    expect(tillerAngleDeg(NaN)).toBe(0)
    expect(tillerAngleDeg(Infinity)).toBe(0)
  })
})
