import { describe, expect, it } from 'vitest'
import { createSimulator } from '../index'
import { toRad } from '../vec'
import { bestTrim, rudderToHold, sailSteady } from './helpers'

/**
 * The acceptance criteria of MCR-167: the curriculum's teaching truths must
 * EMERGE from the force model. Nothing in src/sim knows what a "no-go zone"
 * is; these tests prove the physics teaches it anyway.
 */
describe('curriculum claims', () => {
  it('no-go zone emerges: the boat cannot make way 15 degrees off the wind', () => {
    const deep = bestTrim(15, 40, 5)
    expect(deep.speedMs).toBeLessThan(0.4)
  })

  it('best upwind VMG lives at a close-hauled angle, outside the no-go zone', () => {
    const angles = [25, 35, 40, 45, 50, 55, 60]
    const results = angles.map((a) => ({ angle: a, vmg: bestTrim(a, 40, 5).vmgMs }))
    const best = results.reduce((p, c) => (c.vmg > p.vmg ? c : p))
    expect(best.angle).toBeGreaterThanOrEqual(40)
    expect(best.vmg).toBeGreaterThan(0.5)
  })

  it('beam reach is faster than close-hauled and dead run at best trim', () => {
    const closeHauled = bestTrim(45)
    const beam = bestTrim(90)
    const run = bestTrim(175)
    expect(beam.speedMs).toBeGreaterThan(closeHauled.speedMs)
    expect(beam.speedMs).toBeGreaterThan(run.speedMs)
    expect(beam.speedMs).toBeGreaterThan(1.5) // and it actually sails
  })

  it('over-sheeting slows the boat on a beam reach', () => {
    const best = bestTrim(90)
    const pinned = sailSteady(90, 1, 1, 40, 8)
    expect(pinned.avgSpeedMs).toBeLessThan(best.speedMs * 0.85)
  })

  it('fully eased sails luff close-hauled and the boat coasts down', () => {
    // The lesson context for "ease until it luffs": upwind angles, where a
    // fully eased boom weathervanes. (On a beam reach an 85-degree boom
    // still catches the wind ... that is real sailing, not a bug.)
    const eased = sailSteady(50, 0, 0, 60, 8)
    expect(eased.avgSpeedMs).toBeLessThan(0.4)
  })

  it('heel grows with wind speed, leans away from the wind, and stays bounded', () => {
    const moderate = sailSteady(90, 0.7, 0.7, 50, 5, 4)
    const fresh = sailSteady(90, 0.7, 0.7, 50, 5, 9)
    const heelModerate = moderate.sim.state.heel
    const heelFresh = fresh.sim.state.heel
    // Wind from starboard (+twa): boat heels to port (negative).
    expect(heelModerate).toBeLessThan(0)
    expect(heelFresh).toBeLessThan(heelModerate)
    expect(Math.abs(heelFresh)).toBeLessThanOrEqual(fresh.sim.params.heelMaxRad + 1e-9)
  })

  it('a tack carries through the wind and telemetry records it', () => {
    // Wind from north. Heading +50 puts the wind at TWA -50 (port side).
    const sim = createSimulator({
      initial: { heading: toRad(50), u: 2.5 },
      env: { windSpeedMs: 6, windFromRad: 0 },
      controls: { rudder: 0, mainSheet: 0.9, jibSheet: 0.9 },
    })

    const hold = (targetDeg: number, seconds: number) => {
      const steps = Math.round(seconds * 60)
      for (let i = 0; i < steps; i++) {
        const s = sim.state
        sim.setControls({ rudder: rudderToHold(toRad(targetDeg), s.heading, s.r) })
        sim.stepN(1)
      }
    }

    hold(50, 10) // settle on the original board
    const speedBefore = Math.hypot(sim.state.u, sim.state.v)
    hold(-50, 30) // helm down, through head-to-wind, fill on the new board

    const types = sim.telemetry.events.map((e) => e.type)
    expect(types).toContain('tack_complete')
    expect(types).not.toContain('jibe_complete')

    const speedAfter = Math.hypot(sim.state.u, sim.state.v)
    expect(speedAfter).toBeGreaterThan(1.0)
    expect(speedAfter).toBeGreaterThan(speedBefore * 0.5)
  })
})
