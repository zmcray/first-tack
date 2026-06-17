import { useCallback, useEffect, useState } from 'react'
import { shouldIgnoreKey } from '../render/controls'
import {
  ONBOARDING_STEPS,
  cueForCode,
  initialOnboarding,
  isComplete,
  onboardingReducer,
  type OnboardingState,
  type OnboardingStep,
} from './steps'
import { hasSeenOnboarding, markOnboardingSeen } from './storage'
import './onboarding.css'

/**
 * The first-run controls tour overlay (MCR onboarding). Free Sail gives no clue
 * which keys drive the boat, so this teaches them by doing: it auto-opens the very
 * first time, walks through steer → main → jib → reset, and advances each step as
 * the player actually presses the keys.
 *
 * It is deliberately NON-blocking. The key listener here is SEPARATE from
 * SimCanvas's control wiring — both fire on the same press — so the boat responds
 * while you learn (press A and watch it bear away). Only the card's buttons opt
 * into pointer events; camera drags pass straight through to the canvas.
 *
 * Self-contained: it owns its own open/seen state and persistence, so SimCanvas
 * mounts it with a bare `<Onboarding />`. A small "Controls" pill reopens the tour
 * any time after it is dismissed.
 */
export function Onboarding() {
  // Open automatically on the first ever visit; the replay pill reopens it later.
  const [open, setOpen] = useState(() => !hasSeenOnboarding())
  const [tour, setTour] = useState<OnboardingState>(initialOnboarding)

  const finish = useCallback(() => {
    markOnboardingSeen()
    setOpen(false)
  }, [])

  const restart = useCallback(() => {
    setTour(initialOnboarding)
    setOpen(true)
  }, [])

  // Observe real key presses while the tour is open and advance as each control is
  // demonstrated. Reuses shouldIgnoreKey so OS key-repeat and modifier combos
  // (Cmd-R, etc.) don't tick a step — same filter the sim controls use.
  useEffect(() => {
    if (!open) return
    const onKeyDown = (e: KeyboardEvent): void => {
      if (shouldIgnoreKey(e)) return
      const cue = cueForCode(e.code)
      if (!cue) return
      setTour((prev) => onboardingReducer(prev, cue))
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [open])

  // Persist completion the moment the tour reaches its end, even if the player
  // wanders off without clicking the sign-off button — reaching the last step is
  // proof enough they've seen every control.
  useEffect(() => {
    if (open && isComplete(tour)) markOnboardingSeen()
  }, [open, tour])

  // The replay affordance is always present once the tour is closed, so the keys
  // are never more than one click away — the whole point of the feature.
  if (!open) {
    return (
      <button className="onboarding-replay" type="button" onClick={restart} title="How to sail">
        How to sail
      </button>
    )
  }

  return (
    <div className="onboarding" role="dialog" aria-modal="false" aria-label="How to sail">
      {isComplete(tour) ? (
        <DoneCard onDone={finish} />
      ) : (
        <StepCard
          step={ONBOARDING_STEPS[tour.stepIndex]}
          index={tour.stepIndex}
          total={ONBOARDING_STEPS.length}
          satisfied={tour.satisfied}
          onSkip={finish}
        />
      )}
    </div>
  )
}

function StepCard({
  step,
  index,
  total,
  satisfied,
  onSkip,
}: {
  step: OnboardingStep
  index: number
  total: number
  satisfied: OnboardingState['satisfied']
  onSkip: () => void
}) {
  return (
    <div className="onboarding-card">
      <div className="onboarding-progress" aria-hidden>
        {Array.from({ length: total }, (_, i) => (
          <span key={i} className={`onboarding-dot${i < index ? ' is-done' : i === index ? ' is-active' : ''}`} />
        ))}
      </div>
      <p className="onboarding-eyebrow">
        Step {index + 1} of {total}
      </p>
      <h2 className="onboarding-title">{step.title}</h2>
      <p className="onboarding-body">{step.body}</p>

      <ul className="onboarding-keys">
        {step.hints.map((hint) => {
          const done = satisfied.has(hint.cue)
          return (
            <li key={hint.cue} className={`onboarding-key${done ? ' is-done' : ''}`}>
              <kbd className="onboarding-cap">{hint.cap}</kbd>
              <span className="onboarding-key-note">{hint.note}</span>
              <span className="onboarding-check" aria-hidden>
                {done ? '✓' : ''}
              </span>
            </li>
          )
        })}
      </ul>

      <div className="onboarding-actions">
        <p className="onboarding-hint">Try the keys above — the boat responds as you learn.</p>
        <button className="onboarding-skip" type="button" onClick={onSkip}>
          Skip tour
        </button>
      </div>
    </div>
  )
}

function DoneCard({ onDone }: { onDone: () => void }) {
  return (
    <div className="onboarding-card onboarding-card--done">
      <h2 className="onboarding-title">You're sailing.</h2>
      <p className="onboarding-body">
        Steer with A / D, trim both sails with W / S, and press R if you ever get stuck. Watch the wind cue on the
        left to find your fastest angle. Fair winds.
      </p>
      <button className="onboarding-start" type="button" onClick={onDone}>
        Start sailing
      </button>
    </div>
  )
}
