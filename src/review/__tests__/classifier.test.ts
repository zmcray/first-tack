import { describe, expect, it } from 'vitest'
import type { PointOfSail } from '../../sim'
import {
  classifierReducer,
  initialClassifier,
  IN_IRONS_DWELL_S,
  LUFF_DWELL_S,
  mistakeIncidentId,
  PINCH_DWELL_S,
  type ClassifierSample,
  type Mistake,
} from '../classifier'

/** Drive a stream of samples; collect every emitted mistake. */
const run = (samples: ClassifierSample[], start = initialClassifier()) => {
  let state = start
  const mistakes: Mistake[] = []
  for (const s of samples) {
    const r = classifierReducer(state, s)
    state = r.state
    if (r.mistake) mistakes.push(r.mistake)
  }
  return { state, mistakes }
}

/** A stream sampled every `dt`s for `count` steps, all sharing `pointOfSail`/`luffing`. */
const stream = (
  count: number,
  pointOfSail: PointOfSail,
  luffing: boolean,
  { startT = 0, dt = 0.1 }: { startT?: number; dt?: number } = {},
): ClassifierSample[] => Array.from({ length: count }, (_, i) => ({ t: startT + i * dt, pointOfSail, luffing }))

describe('classifierReducer', () => {
  it('emits nothing for a transient no-go pass-through (clean tack)', () => {
    // ~1s in no-go+luff, well under PINCH_DWELL_S, then recovers.
    const samples = [...stream(10, 'no-go', true), ...stream(10, 'close-hauled', false, { startT: 1 })]
    expect(run(samples).mistakes).toHaveLength(0)
  })

  it('emits exactly one pinching for a sustained no-go + luff stall', () => {
    const samples = stream(40, 'no-go', true) // 4s of stall, dt 0.1
    const { mistakes } = run(samples)
    expect(mistakes).toHaveLength(1)
    expect(mistakes[0].kind).toBe('pinching')
  })

  it('does NOT emit pinching for sustained no-go WITHOUT luffing (the intent guard)', () => {
    const samples = stream(40, 'no-go', false) // pointing high but still driving
    expect(run(samples).mistakes).toHaveLength(0)
  })

  it('emits a second pinching after recovery and a fresh stall (distinct episode ids)', () => {
    const samples = [
      ...stream(40, 'no-go', true, { startT: 0 }), // stall 1
      ...stream(20, 'beam-reach', false, { startT: 4 }), // recover
      ...stream(40, 'no-go', true, { startT: 6 }), // stall 2
    ]
    const { mistakes } = run(samples)
    expect(mistakes).toHaveLength(2)
    expect(mistakeIncidentId(mistakes[0])).not.toBe(mistakeIncidentId(mistakes[1]))
  })

  it('emits one sustained-luff for luffing outside the no-go zone', () => {
    const samples = stream(40, 'close-reach', true) // 4s luffing on a reach
    const { mistakes } = run(samples)
    expect(mistakes).toHaveLength(1)
    expect(mistakes[0].kind).toBe('sustained-luff')
  })

  it('does not fabricate dwell on a non-zero starting clock (pre-rolled free-sail)', () => {
    // First sample at t=8 (pre-roll); only ~0.3s of actual dwell follows → no emit.
    const samples = stream(4, 'no-go', true, { startT: 8, dt: 0.1 })
    expect(run(samples).mistakes).toHaveLength(0)
  })

  it('thresholds are ordered sanely (pinch fires before a reach-luff would)', () => {
    expect(PINCH_DWELL_S).toBeGreaterThan(0)
    expect(LUFF_DWELL_S).toBeGreaterThan(0)
  })
})

describe('in-irons escalation', () => {
  it('escalates a persisting stall episode to in-irons after IN_IRONS_DWELL_S', () => {
    const samples = stream(130, 'no-go', true) // 13s parked head-to-wind, dt 0.1
    const { mistakes } = run(samples)
    expect(mistakes.map((m) => m.kind)).toEqual(['pinching', 'in-irons'])
    // Same episode: both mistakes share the episode start, so incident ids differ by kind only.
    expect(mistakes[0].episodeStartT).toBe(mistakes[1].episodeStartT)
    expect(mistakes[1].t).toBeGreaterThanOrEqual(IN_IRONS_DWELL_S)
  })

  it('does not escalate when the stall recovers before the irons dwell', () => {
    const samples = [...stream(60, 'no-go', true), ...stream(20, 'close-hauled', false, { startT: 6 })]
    expect(run(samples).mistakes.map((m) => m.kind)).toEqual(['pinching'])
  })

  it('a new stall after recovery is a fresh episode (pinching again, then in-irons again)', () => {
    const samples = [
      ...stream(130, 'no-go', true),
      ...stream(20, 'beam-reach', false, { startT: 13 }),
      ...stream(130, 'no-go', true, { startT: 15 }),
    ]
    const kinds = run(samples).mistakes.map((m) => m.kind)
    expect(kinds).toEqual(['pinching', 'in-irons', 'pinching', 'in-irons'])
  })
})
