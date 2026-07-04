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
 *   - the key→action binding map + rate types          (U1, here)
 *   - the pure applyControlInput(current, pressed, dt)  (U2)
 *   - the createControls(sim) stateful handle           (U3)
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
 * (KeyA is the physical A key on any layout). Rudder takes WASD's A/D plus the
 * arrow keys; sheets take W/S (main) and E/Q (jib). Multiple codes may map to
 * the same action.
 */
export const KEY_BINDINGS: Readonly<Record<string, ControlAction>> = {
  KeyA: 'rudder-port',
  ArrowLeft: 'rudder-port',
  KeyD: 'rudder-starboard',
  ArrowRight: 'rudder-starboard',
  KeyW: 'main-in',
  KeyS: 'main-ease',
  KeyE: 'jib-in',
  KeyQ: 'jib-ease',
}

/** Per-second input-feel rates (mirrors RENDER_PARAMS.controls). */
export interface ControlRates {
  /** Rudder slew toward full helm while a steer key is held (units/sec). */
  readonly rudderSlewPerSec: number
  /** Rudder ease back toward center with no steer key held (units/sec). */
  readonly rudderAutoCenterPerSec: number
  /** Mainsheet / jib trim rate while a trim key is held (units/sec). */
  readonly sheetTrimPerSec: number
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

/** Ease a value toward 0 by `step`, never crossing — snaps to exactly +0 once
 *  within a step (so an auto-centering rudder settles dead-center, no jitter). */
const easeToZero = (value: number, step: number): number => {
  if (value > 0) return Math.max(0, value - step)
  if (value < 0) return Math.min(0, value + step)
  return 0
}

/**
 * Sheets-locked mode: for now the main and jib trim as ONE sheet — any trim key
 * (W/S or E/Q) moves both sails together. This halves the control surface while
 * a new sailor learns helm + power; independent main/jib trim is reintroduced
 * later, alongside sail-only maneuvering. Flip this to false — or lift it to a
 * per-session toggle — to restore independent sheets; applyControlInput already
 * branches on it. The two sheets seed equal (0.5), so locking never snaps.
 */
export const SHEETS_LOCKED = true

/** One sheet's trim step: in beats nothing, in+ease cancel, sheets never self-center. */
const trimToward = (value: number, inHeld: boolean, easeHeld: boolean, step: number): number => {
  if (inHeld === easeHeld) return value
  return clamp(value + (inHeld ? 1 : -1) * step, 0, 1)
}

/**
 * Pure control-update step: given the current controls, the pressed key codes,
 * the frame dt, and the feel rates, return the next controls. No DOM, no sim,
 * no mutation of the input — the unit-tested heart of the control feel.
 *
 * Rudder: slews toward +1 (starboard) / -1 (port) while exactly one steer key
 * is held; otherwise (neither, or both — which cancel) eases back toward center.
 * Sheets: trim in/out only while their key is held; they do NOT auto-center.
 * When SHEETS_LOCKED, either sail's key drives both sheets off one shared value
 * so they stay in lockstep; an idle frame leaves them untouched (no snap).
 * Everything is rate * dt (framerate-independent) and clamped to its range.
 */
export const applyControlInput = (
  current: Controls,
  pressed: ReadonlySet<string>,
  dt: number,
  rates: ControlRates,
): Controls => {
  const portHeld = isActionHeld(pressed, 'rudder-port')
  const starboardHeld = isActionHeld(pressed, 'rudder-starboard')
  let rudder: number
  if (starboardHeld === portHeld) {
    // neither, or both (cancel): no net steering input → ease to center
    rudder = easeToZero(current.rudder, rates.rudderAutoCenterPerSec * dt)
  } else {
    const dir = starboardHeld ? 1 : -1
    rudder = clamp(current.rudder + dir * rates.rudderSlewPerSec * dt, -1, 1)
  }

  const step = rates.sheetTrimPerSec * dt

  if (SHEETS_LOCKED) {
    // Either sail's in/ease key trims the pair together. Only force them equal
    // while actually trimming — an idle (or dt=0) frame returns them as-is, so a
    // no-input frame never snaps a stray offset.
    const inHeld = isActionHeld(pressed, 'main-in') || isActionHeld(pressed, 'jib-in')
    const easeHeld = isActionHeld(pressed, 'main-ease') || isActionHeld(pressed, 'jib-ease')
    if (inHeld === easeHeld) return { rudder, mainSheet: current.mainSheet, jibSheet: current.jibSheet }
    const sheet = clamp(current.mainSheet + (inHeld ? 1 : -1) * step, 0, 1)
    return { rudder, mainSheet: sheet, jibSheet: sheet }
  }

  return {
    rudder,
    mainSheet: trimToward(current.mainSheet, isActionHeld(pressed, 'main-in'), isActionHeld(pressed, 'main-ease'), step),
    jibSheet: trimToward(current.jibSheet, isActionHeld(pressed, 'jib-in'), isActionHeld(pressed, 'jib-ease'), step),
  }
}

/**
 * The stateful controls handle. Holds the set of currently-pressed (bound) keys
 * and, each frame, folds them into the sim via the pure step above. Created ONCE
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
      // Share sim.tick's dt contract: never fold a non-finite or non-positive dt
      // into the controls. A NaN dt would write NaN into sim.controls and, since
      // we read it back each frame, poison the rudder permanently.
      if (!Number.isFinite(dt) || dt <= 0) return
      sim.setControls(applyControlInput(sim.controls, pressed, dt, rates))
    },
  }
}
