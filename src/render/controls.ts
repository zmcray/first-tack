import { clamp, type Controls, type Simulator } from '../sim'
import { RENDER_PARAMS } from './renderParams'

/**
 * Boat controls (MCR-170): keyboard input → the sim's rudder + sheets. The DOM
 * wiring (window keydown/keyup) lives in SimCanvas and only calls press()/
 * release() with a key code; everything here is DOM-free so the feel logic is
 * unit-testable headlessly. Input flows strictly press → update(dt) →
 * sim.setControls; the renderer keeps reading the boat's controls off the sim
 * ("one frame, one truth").
 *
 * Layers, landed across MCR-170's units:
 *   - the key→action binding map + rate types              (U1, here)
 *   - the pure stepControlInput(state, pressed, dt)         (U2)
 *   - the createControls(sim) production handle adapter    (U3)
 */

/** The control actions a key can drive. */
export type ControlAction =
  | 'rudder-port'
  | 'rudder-starboard'
  | 'main-in'
  | 'main-ease'
  | 'jib-in'
  | 'jib-ease'

/**
 * Key code (KeyboardEvent.code) → control action. Codes are layout-independent
 * (KeyW is the physical W key on any layout). The two hands split cleanly: the
 * arrow keys steer, the letters work the sails — W/S (main) and E/Q (jib). A
 * and D are deliberately unbound; steering lives on the arrows alone so a new
 * sailor never has two ways to do the same thing. Multiple codes may still map
 * to the same action.
 */
export const KEY_BINDINGS: Readonly<Record<string, ControlAction>> = {
  ArrowLeft: 'rudder-port',
  ArrowRight: 'rudder-starboard',
  KeyW: 'main-in',
  KeyS: 'main-ease',
  KeyE: 'jib-in',
  KeyQ: 'jib-ease',
}

/** Per-second input-feel rates (mirrors RENDER_PARAMS.controls). */
export interface ControlRates {
  /** Natural frequency of the stateful, critically damped rudder response. */
  readonly rudderResponsePerSec: number
  /** Mainsheet / jib trim rate while a trim key is held (units/sec). */
  readonly sheetTrimPerSec: number
}

/** Position + velocity of the player's tiller/rudder motion in control space. */
interface RudderMotionState {
  readonly position: number
  readonly velocity: number
}

/**
 * Exact critically damped response toward a rudder target. Because this is the
 * closed-form solution (rather than an Euler spring), splitting a time interval
 * into 30 Hz or 60 Hz updates produces the same result. Position and velocity
 * are both continuous through press, release, and reversal.
 */
const stepRudderMotion = (
  state: RudderMotionState,
  target: number,
  dt: number,
  responsePerSec: number,
): RudderMotionState => {
  if (!Number.isFinite(dt) || dt <= 0) return state
  const goal = clamp(target, -1, 1)
  const omega = Math.max(0.001, responsePerSec)
  const position = clamp(state.position, -1, 1)
  const velocity = Number.isFinite(state.velocity) ? state.velocity : 0
  const offset = position - goal
  const c = velocity + omega * offset
  const decay = Math.exp(-omega * dt)
  let nextPosition = goal + (offset + c * dt) * decay
  let nextVelocity = (velocity - omega * c * dt) * decay

  nextPosition = clamp(nextPosition, -1, 1)
  if ((nextPosition === 1 && nextVelocity > 0) || (nextPosition === -1 && nextVelocity < 0)) {
    nextVelocity = 0
  }
  if (Math.abs(nextPosition - goal) < 1e-4 && Math.abs(nextVelocity) < 1e-3) {
    return { position: goal, velocity: 0 }
  }
  return { position: nextPosition, velocity: nextVelocity }
}

/**
 * Whether a keydown should be ignored: OS key-repeat (we drive off held-state +
 * dt, not repeat count) and modifier combos (so browser/OS shortcuts like Cmd-R
 * or Cmd-Tab don't also steer). Pure + tested; the DOM handler just forwards the
 * event's flags. keyup is never filtered — releasing must always clean up.
 */
export const shouldIgnoreKey = (e: {
  readonly repeat: boolean
  readonly metaKey: boolean
  readonly ctrlKey: boolean
  readonly altKey: boolean
}): boolean => e.repeat || e.metaKey || e.ctrlKey || e.altKey

/**
 * Whether any pressed key maps to the given action. Allocation-free scan over
 * the (tiny) pressed set, so it is safe to call several times per frame.
 */
export const isActionHeld = (pressed: ReadonlySet<string>, action: ControlAction): boolean => {
  for (const code of pressed) {
    if (KEY_BINDINGS[code] === action) return true
  }
  return false
}

/**
 * Sheets-locked mode: for now the main and jib trim as ONE sheet — any trim key
 * (W/S or E/Q) moves both sails together. This halves the control surface while
 * a new sailor learns helm + power; independent main/jib trim is reintroduced
 * later, alongside sail-only maneuvering. Flip this to false — or lift it to a
 * per-session toggle — to restore independent sheets; stepControlInput already
 * branches on it. The two sheets seed equal (0.5), so locking never snaps.
 */
export const SHEETS_LOCKED = true

/** One sheet's trim step: in beats nothing, in+ease cancel, sheets never self-center. */
const trimToward = (value: number, inHeld: boolean, easeHeld: boolean, step: number): number => {
  if (inHeld === easeHeld) return value
  return clamp(value + (inHeld ? 1 : -1) * step, 0, 1)
}

/** Update sheets only, preserving object identity when no trim value changes. */
const applySheetInput = (
  current: Controls,
  pressed: ReadonlySet<string>,
  dt: number,
  rates: ControlRates,
): Controls => {
  const step = rates.sheetTrimPerSec * dt
  if (SHEETS_LOCKED) {
    const inHeld = isActionHeld(pressed, 'main-in') || isActionHeld(pressed, 'jib-in')
    const easeHeld = isActionHeld(pressed, 'main-ease') || isActionHeld(pressed, 'jib-ease')
    if (inHeld === easeHeld) return current
    const sheet = clamp(current.mainSheet + (inHeld ? 1 : -1) * step, 0, 1)
    if (sheet === current.mainSheet && sheet === current.jibSheet) return current
    return { rudder: current.rudder, mainSheet: sheet, jibSheet: sheet }
  }

  const mainSheet = trimToward(
    current.mainSheet,
    isActionHeld(pressed, 'main-in'),
    isActionHeld(pressed, 'main-ease'),
    step,
  )
  const jibSheet = trimToward(
    current.jibSheet,
    isActionHeld(pressed, 'jib-in'),
    isActionHeld(pressed, 'jib-ease'),
    step,
  )
  return mainSheet === current.mainSheet && jibSheet === current.jibSheet
    ? current
    : { rudder: current.rudder, mainSheet, jibSheet }
}

const rudderTargetFor = (pressed: ReadonlySet<string>): number => {
  const portHeld = isActionHeld(pressed, 'rudder-port')
  const starboardHeld = isActionHeld(pressed, 'rudder-starboard')
  if (portHeld === starboardHeld) return 0
  return starboardHeld ? 1 : -1
}

/**
 * Canonical pure control step used by both production and tests. Position and
 * velocity travel together so press, release, and reversal use the same exact
 * critically damped path everywhere; sheets remain part of the same state
 * transition. No DOM, no sim, and no input mutation.
 *
 * Rudder: responds toward +1 (starboard) / -1 (port) while exactly one steer key
 * is held; otherwise (neither, or both — which cancel) responds toward center.
 * Sheets: trim in/out only while their key is held; they do NOT auto-center.
 * When SHEETS_LOCKED, either sail's key drives both sheets off one shared value
 * so they stay in lockstep; an idle frame leaves them untouched (no snap).
 * Sheet motion uses rate * dt; rudder motion uses the exact closed-form step.
 * Both are frame-rate independent and clamped to their ranges.
 */
export interface ControlInputState {
  readonly controls: Controls
  readonly rudderVelocity: number
}

export const stepControlInput = (
  state: ControlInputState,
  pressed: ReadonlySet<string>,
  dt: number,
  rates: ControlRates,
): ControlInputState => {
  if (!Number.isFinite(dt) || dt <= 0) return state
  const motion = stepRudderMotion(
    { position: state.controls.rudder, velocity: state.rudderVelocity },
    rudderTargetFor(pressed),
    dt,
    rates.rudderResponsePerSec,
  )
  const sheets = applySheetInput(state.controls, pressed, dt, rates)
  const controls = motion.position === sheets.rudder ? sheets : { ...sheets, rudder: motion.position }
  if (controls === state.controls && motion.velocity === state.rudderVelocity) return state
  return { controls, rudderVelocity: motion.velocity }
}

/**
 * The stateful controls handle. Holds the set of currently-pressed (bound) keys
 * and, each frame, folds them into the sim via the canonical pure step above. Created ONCE
 * per session (like the sim) so it survives a context-restore rebuild; the DOM
 * layer calls press/release/clear, the render loop calls update(dt).
 *
 * The only write path to the boat's controls is sim.setControls here — the
 * renderer reads controls back off the sim, so input and physics never diverge.
 */
export interface ControlsHandle {
  /** Register a key as held (no-op for unbound codes; idempotent under key-repeat). */
  press(code: string): void
  /** Release a held key. */
  release(code: string): void
  /** Drop all held keys (e.g. on unmount, so a teardown can't leave a key stuck). */
  clear(): void
  /** Fold the held keys into the sim for this frame. Call BEFORE sim.tick(dt). */
  update(dt: number): void
}

export interface ControlsOptions {
  readonly isActionUnlocked?: (action: ControlAction) => boolean
}

export const createControls = (sim: Simulator, options?: ControlsOptions): ControlsHandle => {
  const pressed = new Set<string>() // allocated once; only bound codes ever enter it
  const rates = RENDER_PARAMS.controls
  let rudderVelocity = 0

  return {
    press(code) {
      const action = KEY_BINDINGS[code]
      if (action && (options?.isActionUnlocked?.(action) ?? true)) pressed.add(code)
    },
    release(code) {
      pressed.delete(code)
    },
    clear() {
      pressed.clear()
    },
    update(dt) {
      const current = sim.controls
      const next = stepControlInput(
        { controls: current, rudderVelocity },
        pressed,
        dt,
        rates,
      )
      rudderVelocity = next.rudderVelocity
      if (next.controls === current) return
      sim.setControls(next.controls)
    },
  }
}
