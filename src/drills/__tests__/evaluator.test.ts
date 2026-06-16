import { describe, expect, it } from 'vitest'
import { FIXED_DT } from '../../sim/integrator'
import type { PointOfSail, SimEventType } from '../../sim'
import { drillEvalReducer, initialDrillEval, type DrillSample, type DrillEvalState } from '../evaluator'
import type { DrillCriteria, Gate } from '../schema'

const spec = (criteria: DrillCriteria, timeLimitS = 30) => ({ criteria, timeLimitS })

/** A per-step sample; `t` defaults to step*FIXED_DT so streams read as step indices. */
const sample = (i: number, over: Partial<DrillSample> = {}): DrillSample => ({
  t: i * FIXED_DT,
  twa: 0,
  pointOfSail: 'beam-reach',
  pos: { x: 0, y: i },
  speed: 3,
  luffing: false,
  events: [],
  ...over,
})

/** Feed a stream of samples through the reducer from the initial state. */
const run = (s: ReturnType<typeof spec>, samples: DrillSample[], init: DrillEvalState = initialDrillEval()) =>
  samples.reduce((st, smp) => drillEvalReducer(s, smp, st), init)

const HOLD = (over: Partial<Extract<DrillCriteria, { kind: 'hold-band' }>> = {}): DrillCriteria => ({
  kind: 'hold-band',
  band: 'close-hauled',
  seconds: 0.05, // ~3 steps at 60Hz, keeps streams short
  failOn: ['no-go'],
  ...over,
})

const GATE: Gate = { a: { x: -5, y: 10 }, b: { x: 5, y: 10 }, through: { x: 0, y: 1 } }
const CROSS = (over: Partial<Extract<DrillCriteria, { kind: 'cross-gate' }>> = {}): DrillCriteria => ({
  kind: 'cross-gate',
  gate: GATE,
  afterManeuver: 'tack',
  controlledSteps: 4,
  minSpeed: 2,
  ...over,
})

describe('drillEvalReducer — hold-band', () => {
  it('passes after holding the band continuously for `seconds`', () => {
    const stream = [0, 1, 2, 3, 4].map((i) => sample(i, { pointOfSail: 'close-hauled' }))
    expect(run(spec(HOLD()), stream).status).toBe('passed')
  })

  it('leaving the band resets the accumulator (fragments do not sum to a pass)', () => {
    const inOut: PointOfSail[] = ['close-hauled', 'close-hauled', 'beam-reach', 'close-hauled', 'beam-reach', 'close-hauled']
    const stream = inOut.map((pos, i) => sample(i, { pointOfSail: pos }))
    expect(run(spec(HOLD()), stream).status).toBe('running')
  })

  it('fails with drifted-to-no-go on a failOn band', () => {
    const stream = [sample(0, { pointOfSail: 'close-hauled' }), sample(1, { pointOfSail: 'no-go' })]
    const out = run(spec(HOLD()), stream)
    expect(out.status).toBe('failed')
    expect(out.gap).toBe('drifted-to-no-go')
  })

  it('fails timed-out past the time limit', () => {
    const stream = [sample(0, { pointOfSail: 'beam-reach' }), sample(200, { pointOfSail: 'beam-reach' })]
    const out = run(spec(HOLD(), 1), stream)
    expect(out.status).toBe('failed')
    expect(out.gap).toBe('timed-out')
  })
})

describe('drillEvalReducer — cross-gate', () => {
  // A controlled tack: event fires, boat dips through irons, then recovers speed on a sailing band.
  const tackThenRecover = (startI: number): DrillSample[] => [
    sample(startI, { events: ['tack_complete'] as SimEventType[], speed: 1, pointOfSail: 'no-go', pos: { x: 0, y: startI } }),
    sample(startI + 1, { speed: 2.5, pointOfSail: 'close-hauled', pos: { x: 0, y: startI + 1 } }),
  ]

  it('passes: controlled tack arms, then a through-direction crossing', () => {
    const stream = [
      sample(0, { pos: { x: 0, y: 0 } }),
      ...tackThenRecover(1), // arms by step 2
      sample(3, { pos: { x: 0, y: 9 } }),
      sample(4, { pos: { x: 0, y: 11 } }), // swept 9→11 crosses the gate at y=10, moving north
    ]
    expect(run(spec(CROSS()), stream).status).toBe('passed')
  })

  it('a fast two-sample path straddling the gate counts exactly one crossing', () => {
    const stream = [sample(0, { pos: { x: 0, y: 2 } }), ...tackThenRecover(1), sample(3, { pos: { x: 0, y: 25 } })]
    expect(run(spec(CROSS()), stream).status).toBe('passed')
  })

  it('a near-miss (never reaches the gate line) does not pass', () => {
    const stream = [sample(0, { pos: { x: 0, y: 2 } }), ...tackThenRecover(1), sample(3, { pos: { x: 0, y: 9.5 } })]
    expect(run(spec(CROSS()), stream).status).toBe('running')
  })

  it('crossing in the wrong direction does not pass (ignored)', () => {
    // armed, but the boat crosses the gate moving SOUTH (against `through`)
    const stream = [
      sample(0, { pos: { x: 0, y: 12 } }),
      ...tackThenRecover(1).map((s) => ({ ...s, pos: { x: 0, y: 12 } })),
      sample(3, { pos: { x: 0, y: 11 } }),
      sample(4, { pos: { x: 0, y: 9 } }), // crosses y=10 moving south
    ]
    expect(run(spec(CROSS()), stream).status).toBe('running')
  })

  it('fails crossed-without-maneuvering when the gate is crossed before any maneuver', () => {
    const stream = [sample(0, { pos: { x: 0, y: 9 } }), sample(1, { pos: { x: 0, y: 11 } })]
    const out = run(spec(CROSS()), stream)
    expect(out.status).toBe('failed')
    expect(out.gap).toBe('crossed-without-maneuvering')
  })

  it('fails tried-to-jibe-not-tack on the wrong maneuver', () => {
    const stream = [sample(0), sample(1, { events: ['jibe_complete'] as SimEventType[] })]
    const out = run(spec(CROSS({ afterManeuver: 'tack' })), stream)
    expect(out.status).toBe('failed')
    expect(out.gap).toBe('tried-to-jibe-not-tack')
  })

  it('fails stalled-in-the-turn when the maneuver never recovers speed within the window', () => {
    const stream = [
      sample(0),
      sample(1, { events: ['tack_complete'] as SimEventType[], speed: 0.3, pointOfSail: 'no-go' }),
      ...[2, 3, 4, 5, 6, 7].map((i) => sample(i, { speed: 0.3, pointOfSail: 'no-go' })), // stuck in irons past controlledSteps
    ]
    const out = run(spec(CROSS()), stream)
    expect(out.status).toBe('failed')
    expect(out.gap).toBe('stalled-in-the-turn')
  })

  it('fails maneuvered-but-missed-gate when armed but time runs out with no crossing', () => {
    const stream = [sample(0, { pos: { x: 0, y: 0 } }), ...tackThenRecover(1), sample(300, { pos: { x: 0, y: 5 } })]
    const out = run(spec(CROSS(), 1), stream)
    expect(out.status).toBe('failed')
    expect(out.gap).toBe('maneuvered-but-missed-gate')
  })
})

describe('drillEvalReducer — cross-gate hardening', () => {
  const tackThenRecover = (startI: number): DrillSample[] => [
    sample(startI, { events: ['tack_complete'] as SimEventType[], speed: 1, pointOfSail: 'no-go', pos: { x: 0, y: startI } }),
    sample(startI + 1, { speed: 2.5, pointOfSail: 'close-hauled', pos: { x: 0, y: startI + 1 } }),
  ]

  it('fails tried-to-tack-not-jibe on the symmetric wrong maneuver (jibe drill, tack fired)', () => {
    const stream = [sample(0), sample(1, { events: ['tack_complete'] as SimEventType[] })]
    const out = run(spec(CROSS({ afterManeuver: 'jibe' })), stream)
    expect(out.status).toBe('failed')
    expect(out.gap).toBe('tried-to-tack-not-jibe')
  })

  it('does not arm while luffing, even at speed on a sailing band — stalls past the window', () => {
    const stream = [
      sample(0),
      sample(1, { events: ['tack_complete'] as SimEventType[], speed: 2.5, pointOfSail: 'close-hauled', luffing: true }),
      ...[2, 3, 4, 5, 6, 7].map((i) => sample(i, { speed: 2.5, pointOfSail: 'close-hauled', luffing: true })),
    ]
    const out = run(spec(CROSS()), stream)
    expect(out.status).toBe('failed')
    expect(out.gap).toBe('stalled-in-the-turn')
  })

  it('ignores a gate crossing while the controlled window is still open (does not mislabel as crossed-without-maneuvering)', () => {
    const stream = [
      sample(0, { pos: { x: 0, y: 8 } }),
      sample(1, { events: ['tack_complete'] as SimEventType[], speed: 0.5, pointOfSail: 'no-go', pos: { x: 0, y: 9 } }),
      sample(2, { speed: 0.5, pointOfSail: 'no-go', pos: { x: 0, y: 11 } }), // crosses while window open, not armed
    ]
    expect(run(spec(CROSS()), stream).status).toBe('running')
  })

  it('is deterministic when a sample lands exactly on the gate line (strict crossing → no spurious pass/fail)', () => {
    const stream = [
      sample(0, { pos: { x: 0, y: 0 } }),
      ...tackThenRecover(1),
      sample(3, { pos: { x: 0, y: 10 } }), // exactly on the gate line
      sample(4, { pos: { x: 0, y: 12 } }),
    ]
    // strict open-segment intersection: a path that lands on / departs the line does not register.
    expect(run(spec(CROSS()), stream).status).toBe('running')
  })
})

describe('drillEvalReducer — latch + purity', () => {
  it('latches the first terminal status; later inputs return it unchanged', () => {
    const passed = run(spec(HOLD()), [0, 1, 2, 3, 4].map((i) => sample(i, { pointOfSail: 'close-hauled' })))
    expect(passed.status).toBe('passed')
    const after = drillEvalReducer(spec(HOLD()), sample(5, { pointOfSail: 'no-go' }), passed)
    expect(after).toBe(passed) // referential — no change once terminal
  })

  it('never mutates its input state', () => {
    const start = Object.freeze(initialDrillEval())
    expect(() => drillEvalReducer(spec(HOLD()), sample(0, { pointOfSail: 'close-hauled' }), start)).not.toThrow()
  })
})
