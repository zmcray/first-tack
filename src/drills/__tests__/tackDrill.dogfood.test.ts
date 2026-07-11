import { describe, expect, it } from 'vitest'
import { createSimulator } from '../../sim'
import type { SimEvent } from '../../sim'
import { drillEvalReducer, initialDrillEval, drillSampleFromStep } from '../evaluator'
import { DRILLS } from '../content'

/**
 * Dogfood harness (MCR-616 QA): can a plausible keyboard tack actually pass
 * the tack-through-gate drill under the retuned physics? Drives the real sim
 * with a scripted rudder profile equivalent to holding D, and runs the real
 * evaluator over the resulting steps.
 */
describe('tack drill is completable with a scripted keyboard tack', () => {
  it('emits tack_complete and passes the drill within the time limit', () => {
    const drill = DRILLS.find((d) => d.id === 'd-tack-through-gate')!
    const spec = { criteria: drill.criteria, timeLimitS: drill.timeLimitS }

    let events: SimEvent['type'][] = []
    let evalState = initialDrillEval()
    let tackSeen = false
    let outcome: { status: string; gap?: string } | null = null

    const sim = createSimulator({
      initial: drill.scenario.initial,
      env: drill.scenario.env,
      onStep: (state, frame) => {
        const evs = events
        events = []
        const sample = drillSampleFromStep(state, frame, evs)
        if (evs.includes('tack_complete')) tackSeen = true
        evalState = drillEvalReducer(spec, sample, evalState)
        if (evalState.status !== 'running' && outcome === null) {
          outcome = { status: evalState.status, gap: evalState.gap ?? undefined }
        }
      },
    })
    sim.onEvent((e) => {
      events = [...events, e.type]
    })

    // Sheeted fully in (what the lesson teaches for a beat), sail 9s on the
    // first leg, then a committed 3s hard-over tack, then straighten.
    const rudderAt = (t: number): number => (t >= 9 && t < 12 ? 1 : 0)

    const dt = 1 / 60
    for (let step = 0; step < 60 * 60 && outcome === null; step++) {
      const t = step * dt
      sim.setControls({ rudder: rudderAt(t), mainSheet: 1, jibSheet: 1 })
      sim.tick(dt)
    }

    expect(tackSeen).toBe(true)
    expect(outcome).not.toBeNull()
    expect(outcome!).toMatchObject({ status: 'passed' })
  })
})
