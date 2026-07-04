import { describe, expect, it } from 'vitest'
import { createAudioCoach, createBrowserAudioCoach, cueForEval } from '../audioCoach'
import { drillEvalReducer, initialDrillEval, type DrillSample, type DrillSpec } from '../evaluator'
import type { PointOfSail } from '../../sim'

const fakeCoach = (nowMs: () => number = () => 1000) => {
  const spoken: Array<{ text: string; rate: number; pitch: number; volume: number }> = []
  let cancelled = 0
  const synth = {
    speak(utterance: { text: string; rate: number; pitch: number; volume: number }) {
      spoken.push({
        text: utterance.text,
        rate: utterance.rate,
        pitch: utterance.pitch,
        volume: utterance.volume,
      })
    },
    cancel() {
      cancelled += 1
    },
  }
  return {
    spoken,
    get cancelled() {
      return cancelled
    },
    coach: createAudioCoach({
      synth,
      createUtterance: (text) => ({ text, rate: 1, pitch: 1, volume: 1 }),
      nowMs,
    }),
  }
}

describe('createAudioCoach', () => {
  it('speaks normalized cues with drill-coach voice defaults', () => {
    const { coach, spoken } = fakeCoach()

    expect(coach.speak('  Hold your reach.  ')).toBe(true)
    expect(spoken).toEqual([{ text: 'Hold your reach.', rate: 0.95, pitch: 1, volume: 0.9 }])
  })

  it('suppresses duplicate cues inside the throttle window', () => {
    const { coach, spoken } = fakeCoach()

    expect(coach.speak('Tack, then cross the gate')).toBe(true)
    expect(coach.speak('Tack, then cross the gate')).toBe(false)
    expect(spoken).toHaveLength(1)
  })

  it('allows forced duplicate cues for explicit state changes', () => {
    const { coach, spoken } = fakeCoach()

    expect(coach.speak('Audio coach on')).toBe(true)
    expect(coach.speak('Audio coach on', { force: true })).toBe(true)
    expect(spoken).toHaveLength(2)
  })

  it('cancels queued speech when stopped', () => {
    const harness = fakeCoach()

    harness.coach.stop()
    expect(harness.cancelled).toBe(1)
  })
})

/** A hold-band spec matching the shipped close-hauled drill's shape. */
const holdBandSpec: DrillSpec = {
  criteria: { kind: 'hold-band', band: 'close-hauled', seconds: 10, failOn: ['no-go'] },
  timeLimitS: 60,
}

const holdSample = (t: number, pointOfSail: PointOfSail): DrillSample => ({
  t,
  twa: 45,
  pointOfSail,
  pos: { x: 0, y: 0 },
  speed: 2,
  luffing: false,
  events: [],
})

describe('cueForEval', () => {
  it('is stable across hold-band ticks — the counter never leaks into the cue', () => {
    // Prime one sample: the very first step has dt=0 (no lastT yet), so holdS is
    // still 0 there — the "holding" phase starts on the second in-band sample.
    let evalState = drillEvalReducer(holdBandSpec, holdSample(0, 'close-hauled'), initialDrillEval())
    const cues = new Set<string>()
    for (let step = 1; step <= 50; step += 1) {
      evalState = drillEvalReducer(holdBandSpec, holdSample(step * 0.1, 'close-hauled'), evalState)
      cues.add(cueForEval(holdBandSpec, evalState))
    }
    expect(evalState.holdS).toBeGreaterThan(0)
    expect(cues).toEqual(new Set(['Holding close-hauled. Keep it steady.']))
  })

  it('changes cue on the phase transition into the band', () => {
    const seeking = cueForEval(holdBandSpec, initialDrillEval())
    let evalState = initialDrillEval()
    evalState = drillEvalReducer(holdBandSpec, holdSample(0.1, 'beam-reach'), evalState)
    evalState = drillEvalReducer(holdBandSpec, holdSample(0.2, 'close-hauled'), evalState)
    evalState = drillEvalReducer(holdBandSpec, holdSample(0.3, 'close-hauled'), evalState)
    expect(seeking).toBe('Find close-hauled and hold it.')
    expect(cueForEval(holdBandSpec, evalState)).toBe('Holding close-hauled. Keep it steady.')
  })

  it('covers both cross-gate phases with stable cues', () => {
    const gateSpec: DrillSpec = {
      criteria: {
        kind: 'cross-gate',
        gate: { a: { x: -5, y: 20 }, b: { x: 5, y: 20 }, through: { x: 0, y: 1 } },
        afterManeuver: 'tack',
        controlledSteps: 120,
        minSpeed: 0.5,
      },
      timeLimitS: 60,
    }
    expect(cueForEval(gateSpec, initialDrillEval())).toBe('Tack, then cross the gate.')
    expect(cueForEval(gateSpec, { ...initialDrillEval(), maneuverArmed: true })).toBe(
      'Maneuver done. Now sail through the gate.',
    )
  })
})

describe('audio coach cue stream (MCR-462 regression)', () => {
  it('stays bounded when fed the eval stream on the 120 ms HUD interval', () => {
    // 30 s of a hold-band attempt: 10 s seeking the band, then 20 s holding it,
    // cue computed every 120 ms exactly as DrillRunner's pushHud does.
    let now = 0
    const { coach, spoken } = fakeCoach(() => now)
    let evalState = initialDrillEval()
    let t = 0
    for (let tick = 0; tick < 250; tick += 1) {
      now = tick * 120
      t = now / 1000
      const band: PointOfSail = t < 10 ? 'beam-reach' : 'close-hauled'
      evalState = drillEvalReducer(holdBandSpec, holdSample(t, band), evalState)
      coach.speak(cueForEval(holdBandSpec, evalState))
    }
    // Bounded: at most one utterance per duplicate window (4.5 s) — ~7 over 30 s,
    // never the ~250 a per-tick counter line would enqueue.
    expect(spoken.length).toBeGreaterThan(1) // both phases spoke
    expect(spoken.length).toBeLessThanOrEqual(Math.ceil(30_000 / 4500) + 1)
    expect(new Set(spoken.map((s) => s.text))).toEqual(
      new Set(['Find close-hauled and hold it.', 'Holding close-hauled. Keep it steady.']),
    )
  })
})

describe('createBrowserAudioCoach', () => {
  it('returns null when the browser speech API is unavailable', () => {
    expect(createBrowserAudioCoach({})).toBeNull()
  })
})
