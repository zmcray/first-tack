import { describe, expect, it } from 'vitest'
import { createSimulator } from '../index'
import { sampleConditions } from '../conditions'
import { toDeg, toRad } from '../vec'

const baseEnv = { windSpeedMs: 6, windFromRad: toRad(10) }

describe('sampleConditions', () => {
  it('keeps steady mode behavior-preserving', () => {
    const sample = sampleConditions('steady', baseEnv, 42)

    expect(sample.environment).toEqual(baseEnv)
    expect(sample.chop).toBe(0)
    expect(sample.gustFactor).toBe(1)
    expect(sample.shiftRad).toBe(0)
  })

  it('generates deterministic bounded gusts, shifts, and chop in varied mode', () => {
    const a = sampleConditions('varied', baseEnv, 35)
    const b = sampleConditions('varied', baseEnv, 35)

    expect(b).toEqual(a)
    expect(a.environment.windSpeedMs).toBeGreaterThanOrEqual(baseEnv.windSpeedMs * 0.72)
    expect(a.environment.windSpeedMs).toBeLessThanOrEqual(baseEnv.windSpeedMs * 1.35)
    expect(Math.abs(toDeg(a.shiftRad))).toBeLessThanOrEqual(14)
    expect(a.chop).toBeGreaterThanOrEqual(0)
    expect(a.chop).toBeLessThanOrEqual(1)
  })

  it('varies over time in varied mode', () => {
    const early = sampleConditions('varied', baseEnv, 5)
    const later = sampleConditions('varied', baseEnv, 75)

    expect(later.environment.windSpeedMs).not.toBeCloseTo(early.environment.windSpeedMs, 8)
    expect(later.environment.windFromRad).not.toBeCloseTo(early.environment.windFromRad, 8)
    expect(later.chop).not.toBeCloseTo(early.chop, 8)
  })
})

describe('createSimulator condition modes', () => {
  it('defaults to steady conditions', () => {
    const sim = createSimulator({ env: baseEnv })

    expect(sim.conditionsMode).toBe('steady')
    expect(sim.conditions.environment).toEqual(baseEnv)
    sim.stepN(240)
    expect(sim.env).toEqual(baseEnv)
    expect(sim.conditions.chop).toBe(0)
  })

  it('can opt into varied conditions without losing deterministic replay', () => {
    const run = (): string[] => {
      const sim = createSimulator({ env: baseEnv, conditionsMode: 'varied' })
      const snapshots: string[] = []
      for (let i = 0; i < 600; i++) {
        sim.stepN(1)
        if (i % 120 === 0) snapshots.push(JSON.stringify({ state: sim.state, env: sim.env, chop: sim.conditions.chop }))
      }
      return snapshots
    }

    expect(run()).toEqual(run())
  })

  it('updates the live environment when condition mode changes', () => {
    const sim = createSimulator({ env: baseEnv })
    sim.setConditionsMode('varied')
    sim.stepN(300)

    expect(sim.conditionsMode).toBe('varied')
    expect(sim.env.windSpeedMs).not.toBe(baseEnv.windSpeedMs)
    expect(sim.conditions.chop).toBeGreaterThan(0)
  })
})
