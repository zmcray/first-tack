import { describe, expect, it } from 'vitest'
import { createSimulator } from '../index'
import { toRad } from '../vec'
import { holdHeading } from './helpers'

/**
 * Regression tests from the MCR-167 code review. Each test encodes a
 * confirmed finding; they failed before the corresponding fix.
 */
describe('review regressions', () => {
  it('small steering wobble around dead astern emits no phantom jibe storm', () => {
    // A human hand (or M4+ waves) wobbles the heading a few degrees across
    // the +/-180 line. Tiny crossings must not fire a jibe_complete each.
    const sim = createSimulator({
      initial: { heading: Math.PI, u: 1.8 },
      env: { windSpeedMs: 6, windFromRad: 0 },
      controls: { rudder: 0, mainSheet: 0, jibSheet: 0 },
    })
    for (let i = 0; i < 60 * 60; i++) {
      // Deterministic +/- wobble, enough to swing TWA a few degrees each side.
      sim.setControls({ rudder: 0.18 * Math.sin(i / 25) })
      sim.stepN(1)
    }
    const jibes = sim.telemetry.events.filter((e) => e.type === 'jibe_complete')
    expect(jibes.length).toBe(0)
  })

  it('a deliberate jibe is still detected', () => {
    // Wind from north. TWA +150 (heading -150) through dead astern to TWA -150.
    const sim = createSimulator({
      initial: { heading: -toRad(150), u: 2 },
      env: { windSpeedMs: 6, windFromRad: 0 },
      controls: { rudder: 0, mainSheet: 0.2, jibSheet: 0.2 },
    })
    holdHeading(sim, -toRad(150), 8)
    holdHeading(sim, toRad(150), 30) // shortest path crosses dead astern
    const types = sim.telemetry.events.map((e) => e.type)
    expect(types).toContain('jibe_complete')
    expect(types).not.toContain('tack_complete')
  })

  it('tick() clamps pathological wall-clock deltas instead of spiraling', () => {
    const sim = createSimulator()
    sim.tick(600) // backgrounded tab resumes after 10 minutes
    expect(sim.state.t).toBeLessThanOrEqual(0.5 + 1e-9)

    const before = sim.state.t
    sim.tick(Number.NaN) // a corrupted frame delta must not poison the accumulator
    sim.tick(1 / 60)
    expect(sim.state.t).toBeGreaterThan(before)
  })

  it('the telemetry event log cannot be corrupted by consumers', () => {
    const sim = createSimulator({
      initial: { heading: toRad(-55), u: 1.5 },
      env: { windSpeedMs: 6, windFromRad: 0 },
      controls: { rudder: 0, mainSheet: 0.7, jibSheet: 0.7 },
    })
    sim.stepN(300)
    sim.setControls({ mainSheet: 0, jibSheet: 0 })
    sim.stepN(120)
    expect(sim.telemetry.events.length).toBeGreaterThan(0)

    const grabbed = sim.telemetry.events as unknown as unknown[]
    grabbed.length = 0 // hostile consumer "consumes" the array
    expect(sim.telemetry.events.length).toBeGreaterThan(0)
  })

  it('HUD luffing readout agrees with the telemetry definition in light air', () => {
    // Becalmed (below the luff gate): the HUD must not show a luff the
    // event stream will never report.
    const sim = createSimulator({
      initial: { heading: toRad(-55), u: 1.5 },
      env: { windSpeedMs: 0.3, windFromRad: 0 },
      controls: { rudder: 0, mainSheet: 0, jibSheet: 0 },
    })
    sim.stepN(300)
    expect(sim.readouts().luffing).toBe(false)
    expect(sim.telemetry.events.filter((e) => e.type === 'luff_start').length).toBe(0)
  })
})
