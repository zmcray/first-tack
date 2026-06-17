import { KEY_BINDINGS, type ControlAction } from '../render/controls'

/**
 * The first-run controls tour (MCR onboarding): Free Sail drops you straight onto
 * the water with no hint of which keys steer or trim, so this walks a new sailor
 * through every control by having them *demonstrate* it. The boat is never frozen
 * — the same keypress that advances the tour also drives the sim, so each lesson
 * is felt, not just read.
 *
 * Two halves, both DOM-free and node-testable (the codebase's house style):
 *   - the step list + the key→cue resolver (here)
 *   - the pure `onboardingReducer` that folds a demonstrated cue into progress.
 *
 * The React overlay (Onboarding.tsx) owns the DOM listener and rendering; it only
 * calls the pure pieces below, so the tour's logic is testable without jsdom.
 */

/**
 * A "cue" is one thing the tour can ask the player to demonstrate. It is the
 * control action a key drives (reused from controls.ts so the bindings never
 * drift) plus `relaunch`, which has no sim control action — `R` reseeds the boat.
 */
export type Cue = ControlAction | 'relaunch'

/**
 * Resolve a KeyboardEvent.code to the cue it demonstrates, or null for keys the
 * tour does not teach. Reuses the live KEY_BINDINGS so adding a steer/trim key in
 * one place teaches it here too; `R` is the one cue with no binding (it reseeds
 * the sim in SimCanvas rather than flowing through the controls handle).
 */
export function cueForCode(code: string): Cue | null {
  if (code === 'KeyR') return 'relaunch'
  return KEY_BINDINGS[code] ?? null
}

/** One key the player presses to satisfy part of a step. */
export interface KeyHint {
  /** The cue this key demonstrates — matched against pressed keys to tick it off. */
  readonly cue: Cue
  /** The key-cap glyph shown in the UI, e.g. `A`, `W`, `R`. */
  readonly cap: string
  /** What the key does, in a few words. */
  readonly note: string
}

export interface OnboardingStep {
  readonly id: 'steer' | 'mainsail' | 'jib' | 'relaunch'
  readonly title: string
  readonly body: string
  /** The keys to demonstrate. The step completes once every hint's cue is pressed. */
  readonly hints: readonly KeyHint[]
}

/**
 * The tour, in order. Steering first (the most urgent thing — a boat with no helm
 * just drifts), then the two sails power → trim, then the recovery key so a sailor
 * who stalls head-to-wind knows the way out instead of feeling stuck.
 */
export const ONBOARDING_STEPS: readonly OnboardingStep[] = [
  {
    id: 'steer',
    title: 'Steer the boat',
    body: 'The rudder. Hold a key to turn; let go and it eases back to center. Arrow keys work too.',
    hints: [
      { cue: 'rudder-port', cap: 'A', note: 'turn to port (left)' },
      { cue: 'rudder-starboard', cap: 'D', note: 'turn to starboard (right)' },
    ],
  },
  {
    id: 'mainsail',
    title: 'Trim the mainsail',
    body: 'The big sail behind you. Sheet it in for power; ease it out to spill wind and slow down.',
    hints: [
      { cue: 'main-in', cap: 'W', note: 'sheet in' },
      { cue: 'main-ease', cap: 'S', note: 'ease out' },
    ],
  },
  {
    id: 'jib',
    title: 'Trim the jib',
    body: 'The smaller sail up front. Same idea — in for power, out to ease.',
    hints: [
      { cue: 'jib-in', cap: 'E', note: 'sheet in' },
      { cue: 'jib-ease', cap: 'Q', note: 'ease out' },
    ],
  },
  {
    id: 'relaunch',
    title: 'Reset anytime',
    body: 'Point too far into the wind and you stall — "in irons." Press R to relaunch from a clean start.',
    hints: [{ cue: 'relaunch', cap: 'R', note: 'relaunch' }],
  },
]

/**
 * Tour progress. `stepIndex` walks 0..N; once it reaches `ONBOARDING_STEPS.length`
 * the tour is complete (the overlay shows its sign-off card). `satisfied` holds the
 * cues demonstrated for the CURRENT step only — it resets to empty on each advance.
 */
export interface OnboardingState {
  readonly stepIndex: number
  readonly satisfied: ReadonlySet<Cue>
}

export const initialOnboarding: OnboardingState = {
  stepIndex: 0,
  satisfied: new Set<Cue>(),
}

/** The tour has covered every step. */
export const isComplete = (state: OnboardingState): boolean =>
  state.stepIndex >= ONBOARDING_STEPS.length

/**
 * Fold a demonstrated cue into the tour. PURE — never mutates its input (tests
 * freeze it); returns the SAME reference when the cue changes nothing (an already
 * complete tour, a cue from another step, or a repeat of one already ticked off),
 * so React can skip a re-render. When the cue completes the current step, advance
 * and clear `satisfied` for the next one.
 */
export function onboardingReducer(state: OnboardingState, cue: Cue): OnboardingState {
  if (isComplete(state)) return state

  const step = ONBOARDING_STEPS[state.stepIndex]
  const required = step.hints.map((h) => h.cue)
  if (!required.includes(cue) || state.satisfied.has(cue)) return state

  const satisfied = new Set(state.satisfied)
  satisfied.add(cue)

  if (required.every((c) => satisfied.has(c))) {
    return { stepIndex: state.stepIndex + 1, satisfied: new Set<Cue>() }
  }
  return { stepIndex: state.stepIndex, satisfied }
}
