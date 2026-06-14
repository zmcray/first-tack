import { describe, expect, it } from 'vitest'
import { JIBE, MANEUVERS, stepFrame, TACK } from '../maneuvers'

describe('stepFrame', () => {
  it('advances and retreats within bounds', () => {
    expect(stepFrame(1, +1, 5)).toBe(2)
    expect(stepFrame(2, -1, 5)).toBe(1)
  })
  it('is bounded: prev at 0 and next at the last frame are no-ops', () => {
    expect(stepFrame(0, -1, 5)).toBe(0)
    expect(stepFrame(4, +1, 5)).toBe(4)
  })
  it('clamps an out-of-range jump', () => {
    expect(stepFrame(99, 0, 5)).toBe(4)
    expect(stepFrame(-99, 0, 5)).toBe(0)
  })
})

describe('maneuver frame data', () => {
  for (const [name, maneuver] of Object.entries(MANEUVERS)) {
    it(`${name}: has at least 3 captioned frames`, () => {
      expect(maneuver.frames.length).toBeGreaterThanOrEqual(3)
      for (const f of maneuver.frames) expect(f.caption.trim().length).toBeGreaterThan(0)
    })
    it(`${name}: the boom finishes on the opposite side it started (the sail crosses)`, () => {
      const first = maneuver.frames[0].boomSide
      const last = maneuver.frames[maneuver.frames.length - 1].boomSide
      expect(first === 'port' || first === 'starboard').toBe(true)
      expect(last).not.toBe(first)
    })
    it(`${name}: exactly one frame is the crossing (boom side flips once)`, () => {
      const sides = maneuver.frames.map((f) => f.boomSide).filter((s) => s !== 'center')
      let flips = 0
      for (let i = 1; i < sides.length; i++) if (sides[i] !== sides[i - 1]) flips++
      expect(flips).toBe(1)
    })
  }

  it('a tack turns the bow up THROUGH the wind (passes through head-to-wind, ~0 deg)', () => {
    const headings = TACK.frames.map((f) => f.headingDeg)
    expect(Math.min(...headings.map(Math.abs))).toBeLessThanOrEqual(10) // a frame near head-to-wind
  })
  it('a jibe turns the stern through the wind (passes through ~downwind, ~180 deg)', () => {
    const headings = JIBE.frames.map((f) => Math.abs(f.headingDeg))
    expect(Math.max(...headings)).toBeGreaterThanOrEqual(170) // a frame near dead-downwind
  })

  it('the boom-crossing (centered) frame sits at the through-the-wind heading, not before it', () => {
    for (const { maneuver, through } of [
      { maneuver: TACK, through: 0 }, // head to wind
      { maneuver: JIBE, through: 180 }, // dead downwind
    ]) {
      const centers = maneuver.frames.filter((f) => f.boomSide === 'center')
      expect(centers).toHaveLength(1)
      // the centered frame must be the one whose heading is closest to `through` —
      // guards against an authored typo that flips a side at the wrong heading.
      const closest = maneuver.frames.reduce((a, b) =>
        Math.abs(Math.abs(b.headingDeg) - through) < Math.abs(Math.abs(a.headingDeg) - through) ? b : a,
      )
      expect(closest.boomSide).toBe('center')
    }
  })
})
