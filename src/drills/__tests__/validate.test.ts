import { describe, expect, it } from 'vitest'
import { assertValidDrills, validateDrill, validateDrills } from '../validate'
import type { Drill, DrillCriteria } from '../schema'

const baseGate = { a: { x: -5, y: 10 }, b: { x: 5, y: 10 }, through: { x: 0, y: 1 } }
const okCross: DrillCriteria = { kind: 'cross-gate', gate: baseGate, afterManeuver: 'tack', controlledSteps: 60, minSpeed: 1.5 }

const drill = (over: Partial<Drill> = {}): Drill => ({
  id: 'd1',
  subSkill: 'tack-through-gate',
  title: 'T',
  objective: 'do the thing',
  scenario: {},
  criteria: okCross,
  timeLimitS: 30,
  criteriaVersion: 1,
  passText: 'nice',
  gapText: {
    'crossed-without-maneuvering': 'x',
    'maneuvered-but-missed-gate': 'x',
    'stalled-in-the-turn': 'x',
    'tried-to-jibe-not-tack': 'x',
    'timed-out': 'x',
  },
  ...over,
})

describe('validateDrill', () => {
  it('accepts a well-formed cross-gate drill', () => {
    expect(validateDrill(drill())).toEqual([])
  })

  it('flags coincident gate endpoints', () => {
    const c: DrillCriteria = { ...okCross, gate: { ...baseGate, b: { x: -5, y: 10 } } }
    expect(validateDrill(drill({ criteria: c })).some((e) => e.message.includes('coincident'))).toBe(true)
  })

  it('flags a gate.through with no direction', () => {
    const c: DrillCriteria = { ...okCross, gate: { ...baseGate, through: { x: 0, y: 0 } } }
    expect(validateDrill(drill({ criteria: c })).some((e) => e.message.includes('no direction'))).toBe(true)
  })

  it('flags non-positive controlledSteps / minSpeed', () => {
    const c: DrillCriteria = { ...okCross, controlledSteps: 0, minSpeed: 0 }
    const errs = validateDrill(drill({ criteria: c }))
    expect(errs.some((e) => e.message.includes('controlledSteps'))).toBe(true)
    expect(errs.some((e) => e.message.includes('minSpeed'))).toBe(true)
  })

  it('flags a missing gapText entry for an emittable gap', () => {
    const d = drill()
    const gapText = { ...d.gapText }
    delete (gapText as Record<string, string>)['stalled-in-the-turn']
    expect(validateDrill({ ...d, gapText }).some((e) => e.message.includes('stalled-in-the-turn'))).toBe(true)
  })

  it('flags a hold-band whose band is also a failOn band', () => {
    const c: DrillCriteria = { kind: 'hold-band', band: 'close-hauled', seconds: 5, failOn: ['close-hauled'] }
    const d = drill({ criteria: c, gapText: { 'drifted-to-no-go': 'x', 'timed-out': 'x' } })
    expect(validateDrill(d).some((e) => e.message.includes('contradiction'))).toBe(true)
  })

  it('flags a non-positive timeLimitS', () => {
    expect(validateDrill(drill({ timeLimitS: 0 })).some((e) => e.message.includes('timeLimitS'))).toBe(true)
  })

  it('flags a duplicate drill id across the set', () => {
    expect(validateDrills([drill(), drill()]).some((e) => e.message.includes('duplicate drill id'))).toBe(true)
  })
})

describe('assertValidDrills (module-load enforcement, MCR-484)', () => {
  it('returns the drills unchanged when valid', () => {
    const drills = [drill()]
    expect(assertValidDrills(drills)).toBe(drills)
  })

  it('throws with every error listed when a drill is invalid', () => {
    expect(() => assertValidDrills([drill({ timeLimitS: 0, title: '' })])).toThrowError(
      /Invalid drills:[\s\S]*title[\s\S]*timeLimitS/,
    )
  })
})
