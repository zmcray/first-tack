import { describe, expect, it } from 'vitest'
import { createSimulator } from '../index'
import { FIXED_DT } from '../integrator'
import type { SimFrame } from '../integrator'

/**
 * The per-fixed-step seam the drill evaluator (MCR-172) grades through. It must
 * fire once per FIXED physics step (60 Hz), not once per rAF tick or HUD poll —
 * coarse sampling misses fast gate crossings.
 */
describe('createSimulator onStep seam', () => {
  it('fires once per fixed step, in order, with increasing sim time', () => {
    const ts: number[] = []
    const sim = createSimulator({ onStep: (state) => ts.push(state.t) })
    sim.stepN(5)
    expect(ts).toHaveLength(5)
    for (let i = 1; i < ts.length; i++) expect(ts[i]).toBeGreaterThan(ts[i - 1])
  })

  it('fires once per FIXED step across a multi-step tick, not once per tick', () => {
    let calls = 0
    const sim = createSimulator({ onStep: () => { calls++ } })
    sim.tick(FIXED_DT * 4 + FIXED_DT / 2) // ~4 fixed steps inside one tick
    expect(calls).toBe(4)
  })

  it('passes the frame that drove the step (twa available for the sample)', () => {
    let frame: SimFrame | null = null
    const sim = createSimulator({ onStep: (_state, f) => { frame = f } })
    sim.stepN(1)
    expect(frame).not.toBeNull()
    expect(typeof (frame as unknown as SimFrame).twa).toBe('number')
  })

  it('a simulator with no onStep behaves identically (no throw, telemetry + readouts intact)', () => {
    const sim = createSimulator({ initial: { heading: 0.5, u: 2 } })
    expect(() => sim.stepN(10)).not.toThrow()
    expect(sim.readouts().speedKn).toBeGreaterThanOrEqual(0)
    expect(Array.isArray(sim.telemetry.events)).toBe(true)
  })
})
