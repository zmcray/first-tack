import { toRad } from '../sim'
import type { DrillRef } from '../lessons/schema'
import type { Drill } from './schema'
import { assertValidDrills } from './validate'

/**
 * The v1 drills, authored as DATA. Scenario seeds (start heading/speed) and gate
 * placement are TUNABLE numbers, set to plausible values here and tuned live while
 * sailing each drill (the PRD's named risk is drill design, not code). The course
 * id matches the lessons course so a learner's drills + lessons share a namespace.
 */

export const DRILLS_COURSE_ID = 'first-tack-v1'

/** Hold the close-hauled groove without pinching into the no-go zone. */
const holdCloseHaul: Drill = {
  id: 'd-hold-close-haul',
  subSkill: 'hold-close-hauled',
  title: 'Hold a close haul',
  objective:
    'Sail as close to the wind as the boat will go and HOLD it — keep her in the close-hauled band without pinching up into the no-go zone.',
  scenario: { initial: { heading: toRad(-50), u: 2.2, pos: { x: 0, y: 0 } }, env: { windSpeedMs: 6, windFromRad: 0 } },
  criteria: { kind: 'hold-band', band: 'close-hauled', seconds: 6, failOn: ['no-go'] },
  timeLimitS: 30,
  criteriaVersion: 1,
  passText: 'Held a close haul. That steady groove just off the wind is where you make ground upwind.',
  gapText: {
    'drifted-to-no-go':
      'You pinched up into the no-go zone and stalled. Bear away a few degrees — point just far enough off the wind to keep the sails full.',
    'timed-out':
      'You never settled into the close-hauled groove. Trim in, steer small, and hold the angle where the windward telltale just lifts.',
  },
}

/** Beat upwind, tack onto the other side, and cross the gate. */
const tackThroughGate: Drill = {
  id: 'd-tack-through-gate',
  subSkill: 'tack-through-gate',
  title: 'Tack through a gate',
  objective: 'Beat upwind, tack cleanly onto the other side, and sail through the gate between the two marks.',
  scenario: { initial: { heading: toRad(-50), u: 2.5, pos: { x: 0, y: 0 } }, env: { windSpeedMs: 6, windFromRad: 0 } },
  criteria: {
    kind: 'cross-gate',
    gate: { a: { x: -14, y: 34 }, b: { x: 2, y: 34 }, through: { x: 0, y: 1 } },
    afterManeuver: 'tack',
    controlledSteps: 600,
    minSpeed: 1.2,
  },
  timeLimitS: 60,
  criteriaVersion: 2,
  passText: 'Tacked and sailed clean through the gate. Turning the bow through the wind without losing the boat is the whole skill.',
  gapText: {
    'crossed-without-maneuvering':
      'You reached the gate without tacking. The drill is to change tack THROUGH the gate — turn the bow through the wind before you cross.',
    'maneuvered-but-missed-gate':
      'Good tack, but you missed the gate. Line up the marks before you turn, and steer for the gap as you come out of the tack.',
    'stalled-in-the-turn':
      'You got stuck head-to-wind (in irons). Carry more speed INTO the tack and turn briskly so momentum carries the bow through the wind.',
    'tried-to-jibe-not-tack':
      'That was a jibe — you turned the stern through the wind. A tack turns the BOW through the wind: head up, not away.',
    'timed-out': 'Ran out of time. Set up the tack earlier and commit to the turn.',
  },
}

/** Sail downwind, jibe under control, and cross the gate. */
const jibeThroughGate: Drill = {
  id: 'd-jibe-through-gate',
  subSkill: 'jibe-through-gate',
  title: 'Jibe through a gate',
  objective: 'Sail downwind, jibe safely — turn the stern through the wind under control — and sail through the gate.',
  scenario: { initial: { heading: toRad(150), u: 3, pos: { x: 0, y: 0 } }, env: { windSpeedMs: 5, windFromRad: 0 } },
  criteria: {
    kind: 'cross-gate',
    gate: { a: { x: -2, y: -28 }, b: { x: 12, y: -28 }, through: { x: 0, y: -1 } },
    afterManeuver: 'jibe',
    controlledSteps: 120,
    minSpeed: 1.5,
  },
  timeLimitS: 60,
  criteriaVersion: 1,
  passText: 'Jibed under control and through the gate. Keeping the boat settled as the boom comes across is the safe-jibe skill.',
  gapText: {
    'crossed-without-maneuvering':
      'You crossed without jibing. The drill is to change tack downwind THROUGH the gate — turn the stern through the wind before you cross.',
    'maneuvered-but-missed-gate':
      'Clean jibe, but you missed the gate. Line up the marks and steer for the gap as the boom settles.',
    'stalled-in-the-turn':
      'The jibe got away from you and you lost the groove. Keep speed on and steer smoothly so the boom crosses under control.',
    'tried-to-tack-not-jibe':
      'That was a tack — bow through the wind. A jibe turns the STERN through the wind: bear away downwind, not up.',
    'timed-out': 'Ran out of time. Set up the jibe earlier and commit to the turn.',
  },
}

/** `assertValidDrills` runs at module load (mirrors `lessons/content`): an invalid drill fails fast in dev/test rather than misgrading. */
export const DRILLS: readonly Drill[] = assertValidDrills([holdCloseHaul, tackThroughGate, jibeThroughGate])

/**
 * Resolve a lesson's `DrillRef` to a built drill — by stable `id` FIRST, then by
 * `subSkill`. A ref whose drill is not built yet returns undefined (the caller
 * falls back to free-sail). Id-first so a future lesson-specific drill variant, or
 * two drills sharing a sub-skill, routes unambiguously.
 */
export function resolveDrill(ref: DrillRef): Drill | undefined {
  return DRILLS.find((d) => d.id === ref.id) ?? DRILLS.find((d) => d.subSkill === ref.subSkill)
}
