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
 * Whether any pressed key maps to the given action. Allocation-free scan over
 * the (tiny) pressed set, so it is safe to call several times per frame.
 */
export const isActionHeld = (pressed: ReadonlySet<string>, action: ControlAction): boolean => {
  for (const code of pressed) {
    if (KEY_BINDINGS[code] === action) return true
  }
  return false
}

// applyControlInput (U2) and createControls (U3) are appended below as those
// units land — see docs/plans/plan-2026-06-14-boat-controls.md.
