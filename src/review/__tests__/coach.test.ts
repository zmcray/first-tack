import { describe, expect, it } from 'vitest'
import type { Mistake } from '../classifier'
import {
  initialThrottle,
  MAX_NUDGES_PER_SESSION,
  NUDGE_COOLDOWN_S,
  NUDGE_SHOW_S,
  nudgeForMistake,
  nudgeThrottleReducer,
} from '../coach'
import type { MistakeKind } from '../schema'

const mistake = (kind: MistakeKind): Mistake => ({ kind, t: 10, episodeStartT: 8 })

describe('nudgeForMistake', () => {
  it('resolves to non-empty reflective copy (a question, not a correction) for each kind', async () => {
    for (const kind of ['pinching', 'sustained-luff'] as const) {
      const nudge = await nudgeForMistake(mistake(kind))
      expect(nudge).not.toBeNull()
      expect(nudge!.text.length).toBeGreaterThan(0)
      expect(nudge!.text.trim().endsWith('?')).toBe(true)
      expect(nudge!.mistakeKind).toBe(kind)
    }
  })
})

describe('nudgeThrottleReducer', () => {
  it('cooldown is at least the visible duration, so one prompt never overlaps another', () => {
    expect(NUDGE_COOLDOWN_S).toBeGreaterThanOrEqual(NUDGE_SHOW_S)
  })

  it('shows the first prompt, suppresses a second within the cooldown, shows one after it', () => {
    let s = initialThrottle()
    let r = nudgeThrottleReducer(s, 0)
    expect(r.show).toBe(true)
    s = r.state

    r = nudgeThrottleReducer(s, NUDGE_COOLDOWN_S - 0.1)
    expect(r.show).toBe(false) // within cooldown
    s = r.state

    r = nudgeThrottleReducer(s, NUDGE_COOLDOWN_S + 0.1)
    expect(r.show).toBe(true) // after cooldown
  })

  it('wedges the cooldown if `at` runs backwards — why callers must pass monotonic wall-clock, not sim-time (MCR-255)', () => {
    // Show a prompt at t=100 (wall-clock seconds). A later mistake whose `at` jumps BACKWARDS
    // (what sim-time does on Relaunch: it resets to the pre-roll) is suppressed forever, because
    // `at - lastShownAt` stays negative < cooldown. The fix is the caller passing performance.now().
    const s = nudgeThrottleReducer(initialThrottle(), 100).state
    const afterReset = nudgeThrottleReducer(s, 10) // backwards "sim-time"
    expect(afterReset.show).toBe(false)
    // Monotonic wall-clock past the cooldown always recovers.
    expect(nudgeThrottleReducer(s, 100 + NUDGE_COOLDOWN_S).show).toBe(true)
  })

  it('suppresses everything past the per-session cap', () => {
    let s = initialThrottle()
    let t = 0
    for (let i = 0; i < MAX_NUDGES_PER_SESSION; i++) {
      const r = nudgeThrottleReducer(s, t)
      expect(r.show).toBe(true)
      s = r.state
      t += NUDGE_COOLDOWN_S
    }
    const capped = nudgeThrottleReducer(s, t + NUDGE_COOLDOWN_S)
    expect(capped.show).toBe(false)
  })
})
