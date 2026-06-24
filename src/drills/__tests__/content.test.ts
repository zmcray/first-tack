import { describe, expect, it } from 'vitest'
import { DRILLS, resolveDrill } from '../content'
import { emittableGaps, validateDrills } from '../validate'
import { createSimulator, pointOfSail } from '../../sim'
import type { BoatState, SimEventType } from '../../sim'
import { FIXED_DT, type SimFrame } from '../../sim/integrator'
import { applyControlInput } from '../../render/controls'
import { RENDER_PARAMS } from '../../render/renderParams'
import { drillEvalReducer, initialDrillEval, type DrillEvalState, type DrillSample } from '../evaluator'
import type { DrillRef } from '../../lessons/schema'
import type { Drill } from '../schema'

type KeysAt = (t: number) => readonly string[]

function runKeyboardScript(drill: Drill, keysAt: KeysAt): DrillEvalState {
  const spec = { criteria: drill.criteria, timeLimitS: drill.timeLimitS }
  let evalState = initialDrillEval()
  let eventBuf: SimEventType[] = []
  const sim = createSimulator({
    initial: drill.scenario.initial,
    env: drill.scenario.env,
    onStep(state: BoatState, frame: SimFrame) {
      const events = eventBuf
      eventBuf = []
      const sample: DrillSample = {
        t: state.t,
        twa: frame.twa,
        pointOfSail: pointOfSail(frame.twa),
        pos: state.pos,
        speed: Math.hypot(state.u, state.v),
        luffing: frame.luffing,
        events,
      }
      evalState = drillEvalReducer(spec, sample, evalState)
    },
  })
  sim.onEvent((e) => {
    eventBuf = [...eventBuf, e.type]
  })

  for (let i = 0; i < drill.timeLimitS / FIXED_DT && evalState.status === 'running'; i++) {
    const t = i * FIXED_DT
    sim.setControls(applyControlInput(sim.controls, new Set(keysAt(t)), FIXED_DT, RENDER_PARAMS.controls))
    sim.stepN(1)
  }
  return evalState
}

describe('shipped DRILLS', () => {
  it('validates with zero errors', () => {
    expect(validateDrills(DRILLS)).toEqual([])
  })

  it('ships the 3 v1 drills binding existing sub-skills', () => {
    expect(DRILLS).toHaveLength(3)
    expect(DRILLS.map((d) => d.subSkill).sort()).toEqual(['hold-close-hauled', 'jibe-through-gate', 'tack-through-gate'])
  })

  it('every drill has task-gap-action copy for every gap its criterion can emit', () => {
    for (const d of DRILLS) {
      for (const gap of emittableGaps(d.criteria)) {
        expect((d.gapText[gap] ?? '').length, `${d.id} missing ${gap}`).toBeGreaterThan(0)
      }
    }
  })

  it('drill ids are unique and stable-looking (kebab, d- prefix)', () => {
    const ids = DRILLS.map((d) => d.id)
    expect(new Set(ids).size).toBe(ids.length)
    for (const id of ids) expect(id).toMatch(/^d-[a-z-]+$/)
  })

  it('tuned tack gate is reachable after a committed keyboard tack', () => {
    const drill = DRILLS.find((d) => d.id === 'd-tack-through-gate')!
    const out = runKeyboardScript(drill, (t) => {
      if (t < 2) return ['KeyW']
      if (t < 4) return []
      if (t < 30) return ['KeyD']
      if (t < 33) return []
      return ['KeyW']
    })
    expect(out.status).toBe('passed')
  })

  it('jibe gate remains reachable, while an undercommitted bear-away fails before jibing', () => {
    const drill = DRILLS.find((d) => d.id === 'd-jibe-through-gate')!
    const pass = runKeyboardScript(drill, (t) => {
      if (t < 3) return ['KeyS']
      if (t < 5) return []
      if (t < 10) return ['KeyD']
      if (t < 12) return []
      return ['KeyS']
    })
    expect(pass.status).toBe('passed')

    const earlyCross = runKeyboardScript(drill, (t) => {
      if (t < 3) return ['KeyS']
      if (t < 5) return []
      if (t < 8) return ['KeyD']
      return []
    })
    expect(earlyCross.status).toBe('failed')
    expect(earlyCross.gap).toBe('crossed-without-maneuvering')
  })
})

describe('resolveDrill (lesson→drill router)', () => {
  const ref = (over: Partial<DrillRef>): DrillRef => ({ id: 'x', subSkill: 'boat-tour', label: '', ...over })

  it('resolves by drill id first, even when the sub-skill differs', () => {
    expect(resolveDrill(ref({ id: 'd-hold-close-haul', subSkill: 'tack-through-gate' }))?.id).toBe('d-hold-close-haul')
  })

  it('falls back to sub-skill when no id matches', () => {
    expect(resolveDrill(ref({ id: 'nope', subSkill: 'hold-close-hauled' }))?.id).toBe('d-hold-close-haul')
  })

  it('returns undefined for an unbuilt drill (lesson CTA falls back to free-sail)', () => {
    expect(resolveDrill(ref({ id: 'l1-drill-boat-tour', subSkill: 'boat-tour' }))).toBeUndefined()
  })
})
