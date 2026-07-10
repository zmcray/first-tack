import { describe, expect, it } from 'vitest'
import { createSimulator, FIXED_DT, initialState, toRad } from '../../sim'
import { blendPose, createBlendedPose, lerp, lerpAngle } from '../interpolate'

/**
 * MCR-494 fixed-timestep render interpolation. The headless preview suspends
 * rAF, so smoothness is verified here at the math/accumulator seam instead:
 * lerpAngle wrap behavior, blendPose endpoints/clamping, and the simulator's
 * prevState/alpha() contract that loop.ts blends with.
 */

describe('lerpAngle', () => {
  it('lerps plainly when no wrap is involved', () => {
    expect(lerpAngle(0, 1, 0.5)).toBeCloseTo(0.5, 12)
    expect(lerpAngle(-0.4, 0.4, 0.25)).toBeCloseTo(-0.2, 12)
  })

  it('takes the short way across the ±π seam', () => {
    const a = toRad(175)
    const b = toRad(-175) // 10° away through 180°, 350° the long way
    const mid = lerpAngle(a, b, 0.5)
    // Midpoint is ±180°, NOT 0° (the long-way midpoint).
    expect(Math.abs(Math.abs(mid) - Math.PI)).toBeLessThan(1e-9)
    // And never whips through 0 at any t.
    for (const t of [0.1, 0.3, 0.7, 0.9]) {
      expect(Math.abs(lerpAngle(a, b, t))).toBeGreaterThan(toRad(170))
    }
  })

  it('hits both endpoints exactly (mod 2π)', () => {
    const a = toRad(175)
    const b = toRad(-175)
    expect(lerpAngle(a, b, 0)).toBeCloseTo(a, 12)
    expect(lerpAngle(a, b, 1)).toBeCloseTo(b, 12)
  })
})

describe('blendPose', () => {
  const prev = initialState({ pos: { x: 0, y: 10 }, heading: toRad(170), heel: 0.1, u: 1, v: 0.1, r: 0.2, t: 1 })
  const curr = initialState({ pos: { x: 4, y: 14 }, heading: toRad(-170), heel: 0.3, u: 2, v: 0.2, r: 0.4, t: 2 })

  it('returns prev fields at alpha 0 and curr fields at alpha 1', () => {
    const out = createBlendedPose()
    blendPose(prev, curr, 0, out)
    expect(out.pos).toEqual(prev.pos)
    expect(out.heading).toBeCloseTo(prev.heading, 12)
    expect(out.heel).toBeCloseTo(prev.heel, 12)
    blendPose(prev, curr, 1, out)
    expect(out.pos).toEqual(curr.pos)
    expect(out.heading).toBeCloseTo(curr.heading, 12)
    expect(out.heel).toBeCloseTo(curr.heel, 12)
  })

  it('blends position/heel linearly and heading through the wrap', () => {
    const out = blendPose(prev, curr, 0.5, createBlendedPose())
    expect(out.pos.x).toBeCloseTo(2, 12)
    expect(out.pos.y).toBeCloseTo(12, 12)
    expect(out.heel).toBeCloseTo(0.2, 12)
    expect(out.t).toBeCloseTo(1.5, 12)
    expect(Math.abs(Math.abs(out.heading) - Math.PI)).toBeLessThan(1e-9) // short way: through 180°
  })

  it('clamps alpha outside [0, 1]', () => {
    const out = createBlendedPose()
    blendPose(prev, curr, -0.5, out)
    expect(out.pos.x).toBeCloseTo(prev.pos.x, 12)
    blendPose(prev, curr, 1.5, out)
    expect(out.pos.x).toBeCloseTo(curr.pos.x, 12)
  })

  it('mirrors non-posed fields from curr and reuses out (no allocation)', () => {
    const out = createBlendedPose()
    const returned = blendPose(prev, curr, 0.25, out)
    expect(returned).toBe(out)
    expect(out.u).toBe(curr.u)
    expect(out.v).toBe(curr.v)
    expect(out.r).toBe(curr.r)
  })

  it('lerp is exact at endpoints and linear between', () => {
    expect(lerp(3, 7, 0)).toBe(3)
    expect(lerp(3, 7, 1)).toBe(7)
    expect(lerp(3, 7, 0.25)).toBeCloseTo(4, 12)
  })
})

describe('simulator prevState/alpha seam', () => {
  it('starts with prevState === state and alpha 0', () => {
    const sim = createSimulator()
    expect(sim.prevState).toBe(sim.state)
    expect(sim.alpha()).toBe(0)
  })

  it('accumulates a sub-step tick into alpha without stepping', () => {
    const sim = createSimulator()
    const before = sim.state
    sim.tick(FIXED_DT * 0.5) // a 120 Hz frame: no fixed step runs
    expect(sim.state).toBe(before)
    expect(sim.prevState).toBe(before)
    expect(sim.alpha()).toBeCloseTo(0.5, 9)
  })

  it('exposes the pre-step state and the remainder after a step runs', () => {
    const sim = createSimulator({ initial: { u: 2 } })
    const before = sim.state
    sim.tick(FIXED_DT * 0.5)
    sim.tick(FIXED_DT * 0.75) // crosses one fixed step; 0.25 of a step remains
    expect(sim.prevState).toBe(before) // state as of just before the step
    expect(sim.state).not.toBe(before)
    expect(sim.state.t).toBeCloseTo(FIXED_DT, 9)
    expect(sim.alpha()).toBeCloseTo(0.25, 6)
  })

  it('alpha stays in [0, 1) across many uneven (non-60 Hz) frames', () => {
    const sim = createSimulator({ initial: { u: 2 } })
    for (const dt of [1 / 120, 1 / 90, 1 / 144, 1 / 60, 1 / 75, 0.013, 0.009]) {
      sim.tick(dt)
      expect(sim.alpha()).toBeGreaterThanOrEqual(0)
      expect(sim.alpha()).toBeLessThan(1)
    }
  })

  it('stepN also refreshes prevState (one step behind state)', () => {
    const sim = createSimulator({ initial: { u: 2 } })
    sim.stepN(3)
    expect(sim.prevState.t).toBeCloseTo(2 * FIXED_DT, 9)
    expect(sim.state.t).toBeCloseTo(3 * FIXED_DT, 9)
  })
})
