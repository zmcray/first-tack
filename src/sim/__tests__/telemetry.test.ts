import { describe, expect, it } from 'vitest'
import { createSimulator } from '../index'
import { pointOfSail, NO_GO_HALF_ANGLE_RAD } from '../telemetry'
import { toRad } from '../vec'
import { rudderToHold } from './helpers'

describe('point of sail classification', () => {
  it('buckets the true wind angle', () => {
    expect(pointOfSail(toRad(10))).toBe('no-go')
    expect(pointOfSail(toRad(-45))).toBe('close-hauled')
    expect(pointOfSail(toRad(70))).toBe('close-reach')
    expect(pointOfSail(toRad(-90))).toBe('beam-reach')
    expect(pointOfSail(toRad(130))).toBe('broad-reach')
    expect(pointOfSail(toRad(178))).toBe('run')
  })

  it('no-go half angle is the documented constant', () => {
    expect(NO_GO_HALF_ANGLE_RAD).toBeCloseTo(toRad(40), 10)
  })
})

describe('telemetry events', () => {
  it('easing the sheets emits luff_start; trimming back emits luff_end', () => {
    const sim = createSimulator({
      initial: { heading: toRad(-55), u: 1.5 }, // wind from north, close-hauled on starboard
      env: { windSpeedMs: 6, windFromRad: 0 },
      controls: { rudder: 0, mainSheet: 0.7, jibSheet: 0.7 },
    })
    sim.stepN(600)
    expect(sim.telemetry.events.map((e) => e.type)).not.toContain('luff_start')

    sim.setControls({ mainSheet: 0, jibSheet: 0 })
    sim.stepN(120)
    expect(sim.telemetry.events.map((e) => e.type)).toContain('luff_start')

    sim.setControls({ mainSheet: 0.7, jibSheet: 0.7 })
    sim.stepN(120)
    expect(sim.telemetry.events.map((e) => e.type)).toContain('luff_end')
  })

  it('steering into the no-go zone emits no_go_entry, bearing away emits no_go_exit', () => {
    const sim = createSimulator({
      initial: { heading: toRad(-60), u: 2 }, // TWA +60
      env: { windSpeedMs: 6, windFromRad: 0 },
      controls: { rudder: 0, mainSheet: 0.8, jibSheet: 0.8 },
    })

    const hold = (targetDeg: number, seconds: number) => {
      const steps = Math.round(seconds * 60)
      for (let i = 0; i < steps; i++) {
        const s = sim.state
        sim.setControls({ rudder: rudderToHold(toRad(targetDeg), s.heading, s.r) })
        sim.stepN(1)
      }
    }

    hold(-60, 5)
    hold(-25, 8) // pinch into the cone, briefly ... a parked boat has no steerage
    expect(sim.telemetry.events.map((e) => e.type)).toContain('no_go_entry')

    hold(-70, 20) // bear away while momentum remains
    expect(sim.telemetry.events.map((e) => e.type)).toContain('no_go_exit')

    const posChanges = sim.telemetry.events.filter((e) => e.type === 'point_of_sail_change')
    expect(posChanges.length).toBeGreaterThan(0)
  })

  it('subscribers receive events and can unsubscribe', () => {
    const sim = createSimulator({
      initial: { heading: toRad(-55), u: 1.5 },
      env: { windSpeedMs: 6, windFromRad: 0 },
      controls: { rudder: 0, mainSheet: 0.7, jibSheet: 0.7 },
    })
    const seen: string[] = []
    const off = sim.onEvent((e) => seen.push(e.type))
    sim.stepN(300)
    sim.setControls({ mainSheet: 0, jibSheet: 0 })
    sim.stepN(120)
    expect(seen).toContain('luff_start')

    off()
    const count = seen.length
    sim.setControls({ mainSheet: 0.7, jibSheet: 0.7 })
    sim.stepN(120)
    expect(seen.length).toBe(count)
  })
})
