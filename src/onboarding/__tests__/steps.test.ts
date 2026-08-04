import { describe, expect, it } from 'vitest'
import { KEY_BINDINGS } from '../../render/controls'
import {
  ONBOARDING_STEPS,
  cueForCode,
  initialOnboarding,
  isComplete,
  onboardingReducer,
  type Cue,
  type OnboardingState,
} from '../steps'

/** Drive a fresh tour through a sequence of cues and return the final state. */
const run = (cues: Cue[]): OnboardingState =>
  cues.reduce(onboardingReducer, initialOnboarding)

describe('cueForCode', () => {
  it('maps every steer/trim binding to its control action (no drift from controls.ts)', () => {
    for (const [code, action] of Object.entries(KEY_BINDINGS)) {
      expect(cueForCode(code)).toBe(action)
    }
  })

  it('maps R to the relaunch cue (which has no sim binding)', () => {
    expect(cueForCode('KeyR')).toBe('relaunch')
    expect(KEY_BINDINGS.KeyR).toBeUndefined() // R is special-cased, not a control binding
  })

  it('returns null for keys the tour does not teach', () => {
    expect(cueForCode('Space')).toBeNull()
    expect(cueForCode('KeyZ')).toBeNull()
  })
})

describe('ONBOARDING_STEPS shape', () => {
  it('teaches steer → sails → reset in order (sails are one locked step now)', () => {
    expect(ONBOARDING_STEPS.map((s) => s.id)).toEqual(['steer', 'sails', 'relaunch'])
  })

  it('every hint key cap resolves back to the cue it claims to teach', () => {
    // Caps are display glyphs: a single uppercase letter maps to KeyX, and the
    // steering arrows map to their ArrowX codes.
    const codeForCap = (cap: string): string =>
      cap === '←' ? 'ArrowLeft' : cap === '→' ? 'ArrowRight' : `Key${cap}`
    for (const step of ONBOARDING_STEPS) {
      for (const hint of step.hints) {
        expect(cueForCode(codeForCap(hint.cap))).toBe(hint.cue)
      }
    }
  })

  it('gives every step a title, body, and at least one key to press', () => {
    for (const step of ONBOARDING_STEPS) {
      expect(step.title.trim().length).toBeGreaterThan(0)
      expect(step.body.trim().length).toBeGreaterThan(0)
      expect(step.hints.length).toBeGreaterThan(0)
    }
  })
})

describe('onboardingReducer', () => {
  it('starts on step 0 with nothing satisfied', () => {
    expect(initialOnboarding.stepIndex).toBe(0)
    expect(initialOnboarding.satisfied.size).toBe(0)
    expect(isComplete(initialOnboarding)).toBe(false)
  })

  it('requires every hint in a step before advancing', () => {
    const afterPort = onboardingReducer(initialOnboarding, 'rudder-port')
    expect(afterPort.stepIndex).toBe(0) // still steering — D not pressed yet
    expect(afterPort.satisfied.has('rudder-port')).toBe(true)

    const afterBoth = onboardingReducer(afterPort, 'rudder-starboard')
    expect(afterBoth.stepIndex).toBe(1) // advanced to mainsail
    expect(afterBoth.satisfied.size).toBe(0) // satisfied resets for the new step
  })

  it('ignores cues that belong to other steps', () => {
    // On the steering step, a mainsail cue must not tick anything.
    const next = onboardingReducer(initialOnboarding, 'main-in')
    expect(next).toBe(initialOnboarding) // same reference — no change
  })

  it('is idempotent under key-repeat of an already-satisfied cue', () => {
    const once = onboardingReducer(initialOnboarding, 'rudder-port')
    const twice = onboardingReducer(once, 'rudder-port')
    expect(twice).toBe(once) // same reference, no spurious re-render
  })

  it('never mutates its input', () => {
    const frozen = Object.freeze({ ...initialOnboarding, satisfied: new Set<Cue>() })
    expect(() => onboardingReducer(frozen, 'rudder-port')).not.toThrow()
    expect(frozen.satisfied.size).toBe(0)
  })

  it('completes after demonstrating every cue of every step', () => {
    const final = run(['rudder-port', 'rudder-starboard', 'main-in', 'main-ease', 'relaunch'])
    expect(isComplete(final)).toBe(true)
    expect(final.stepIndex).toBe(ONBOARDING_STEPS.length)
  })

  it('is a no-op once complete', () => {
    const final = run(['rudder-port', 'rudder-starboard', 'main-in', 'main-ease', 'relaunch'])
    expect(onboardingReducer(final, 'rudder-port')).toBe(final)
  })
})
