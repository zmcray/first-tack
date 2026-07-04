import { describe, expect, it } from 'vitest'
import { createAudioCoach, createBrowserAudioCoach } from '../audioCoach'

const fakeCoach = () => {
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
      nowMs: () => 1000,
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

describe('createBrowserAudioCoach', () => {
  it('returns null when the browser speech API is unavailable', () => {
    expect(createBrowserAudioCoach({})).toBeNull()
  })
})
