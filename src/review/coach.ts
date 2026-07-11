import type { Mistake } from './classifier'
import type { MistakeKind } from './schema'

/**
 * The in-sim reflective coaching prompt (MCR-176) — the sim-side pump-rung complement to
 * the lesson tutor. `nudgeForMistake` is a plain ASYNC function (NOT a NudgeStrategy
 * interface): async from day one so a live LLM coach (MCR-181) can replace it without a
 * breaking UI retrofit, but no premature abstraction. v1 resolves instantly (like
 * `scriptedTutor`). Copy is a reflection — a question pointing at an observable the learner
 * may not have connected — never a correction. The throttle stays a sync pure reducer.
 */

export interface CoachingNudge {
  readonly mistakeKind: MistakeKind
  /** The coach's words — serializable string, never JSX (mirrors TutorMove.text). */
  readonly text: string
}

const NUDGE_COPY: Record<MistakeKind, string> = {
  pinching: 'What happened to your speed just now?',
  'sustained-luff': 'Your sails are flogging — what is the wind doing relative to them?',
  // The one deliberate instruction (not a reflection): a boat parked head-to-wind for
  // 12+ seconds has nothing observable left to reflect on — teach the way out. The sim
  // currently has no sternway, so a parked boat genuinely cannot steer itself free;
  // until backing physics exist (MCR backlog), R is the only honest escape.
  'in-irons': 'You are in irons — stuck head-to-wind, and the rudder has no bite without speed. Press R to relaunch with way on.',
}

/** Resolve the reflective prompt for a mistake. Async so MCR-181's LLM coach drops in cleanly. */
export function nudgeForMistake(mistake: Mistake): Promise<CoachingNudge | null> {
  const text = NUDGE_COPY[mistake.kind]
  if (!text) return Promise.resolve(null)
  return Promise.resolve({ mistakeKind: mistake.kind, text })
}

/** Seconds a prompt stays visible before auto-dismiss. */
export const NUDGE_SHOW_S = 7
/** Seconds between prompts. MUST be >= NUDGE_SHOW_S so one never appears while another is up. */
export const NUDGE_COOLDOWN_S = 8
/** Hard cap per session — honors the workload cap and Mayer coherence. */
export const MAX_NUDGES_PER_SESSION = 6

export interface ThrottleState {
  /** Seconds the current prompt became visible, or null when none is showing. */
  readonly visibleSince: number | null
  readonly lastShownAt: number | null
  readonly shownCount: number
}

export const initialThrottle = (): ThrottleState => ({ visibleSince: null, lastShownAt: null, shownCount: 0 })

/**
 * Decide whether a freshly detected mistake at time `at` should surface a prompt: suppressed
 * past the session cap, suppressed within the cooldown (measured from the prior prompt's
 * appearance, and since the cooldown >= the visible duration, one is never shown while another
 * is up). Pure — never mutates.
 *
 * `at` MUST be MONOTONIC WALL-CLOCK seconds (e.g. `performance.now() / 1000`) — NOT sim-time.
 * Sim-time resets to the pre-roll on Relaunch, which runs the clock backwards and wedges the
 * cooldown so every later prompt is suppressed (MCR-255).
 */
export function nudgeThrottleReducer(state: ThrottleState, at: number): { state: ThrottleState; show: boolean } {
  if (state.shownCount >= MAX_NUDGES_PER_SESSION) return { state, show: false }
  if (state.lastShownAt !== null && at - state.lastShownAt < NUDGE_COOLDOWN_S) return { state, show: false }
  return { state: { visibleSince: at, lastShownAt: at, shownCount: state.shownCount + 1 }, show: true }
}

export interface NudgePresenterOptions {
  /**
   * Monotonic WALL-CLOCK seconds (default `performance.now() / 1000`) — NOT sim-time.
   * Sim-time resets to the pre-roll on relaunch/retry, which would make the cooldown
   * compare against a stale, higher timestamp and suppress every later prompt (MCR-255).
   */
  readonly now?: () => number
  /** Surface a resolved nudge (e.g. React setState). */
  readonly show: (nudge: CoachingNudge) => void
  /** Auto-dismiss after NUDGE_SHOW_S. */
  readonly hide: () => void
}

export interface NudgePresenter {
  /** Offer a freshly detected mistake; the presenter decides whether a prompt surfaces. */
  offer(mistake: Mistake): void
  /** Tear down: block in-flight resolves from calling show/hide and clear the auto-hide timer. */
  dispose(): void
}

/**
 * The presentation engine for the in-sim reflective prompt, shared by every sim surface
 * (free-sail SimCanvas, DrillRunner, and any future scenario player). Owns the throttle
 * state, the async `nudgeForMistake` resolve, the NUDGE_SHOW_S auto-hide timer, and the
 * alive gate so a resolve landing after teardown never calls back into a dead component.
 * When MCR-181 makes the resolve genuinely async (LLM coach), retry/timeout/cancellation
 * policy lands here exactly once.
 */
export function createNudgePresenter({
  now = () => performance.now() / 1000,
  show,
  hide,
}: NudgePresenterOptions): NudgePresenter {
  let throttle = initialThrottle()
  let alive = true
  let hideTimer: ReturnType<typeof setTimeout> | undefined

  return {
    offer(mistake) {
      const t = nudgeThrottleReducer(throttle, now())
      throttle = t.state
      if (!t.show) return
      void nudgeForMistake(mistake)
        .then((n) => {
          if (!alive || !n) return
          show(n)
          clearTimeout(hideTimer)
          hideTimer = setTimeout(() => {
            if (alive) hide()
          }, NUDGE_SHOW_S * 1000)
        })
        .catch(() => {}) // a future LLM coach (MCR-181) rejecting degrades to no prompt
    },
    dispose() {
      alive = false
      clearTimeout(hideTimer)
    },
  }
}
