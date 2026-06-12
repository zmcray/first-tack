import { describe, expect, it } from 'vitest'
import { createSimulator, type Simulator } from '../index'
import { toRad } from '../vec'

/**
 * Fixed timestep + pure functions = bit-identical replays. This is the
 * foundation for ghost runs, drill replays, and trustworthy regression
 * fixtures (same-device; see research/05 on cross-engine trig drift).
 */
const runScripted = (): string[] => {
  const sim = createSimulator({
    initial: { heading: toRad(-70), u: 0.5 },
    env: { windSpeedMs: 7, windFromRad: toRad(10) },
    controls: { rudder: 0, mainSheet: 0.4, jibSheet: 0.4 },
  })

  const snapshots: string[] = []
  const script: Record<number, Parameters<Simulator['setControls']>[0]> = {
    0: { mainSheet: 0.6, jibSheet: 0.55 },
    600: { rudder: 0.35 },
    1100: { rudder: 0 },
    1700: { mainSheet: 0.9, jibSheet: 0.85 },
  }

  for (let i = 0; i <= 2400; i++) {
    const change = script[i]
    if (change) sim.setControls(change)
    sim.stepN(1)
    if (i % 600 === 0) snapshots.push(JSON.stringify(sim.state))
  }
  snapshots.push(JSON.stringify(sim.state))
  snapshots.push(JSON.stringify(sim.telemetry.events))
  return snapshots
}

describe('determinism', () => {
  it('identical inputs produce bit-identical trajectories and events', () => {
    const a = runScripted()
    const b = runScripted()
    expect(a.length).toBeGreaterThan(2)
    for (let i = 0; i < a.length; i++) {
      expect(b[i]).toBe(a[i])
    }
  })
})
