import { dot, pointOfSail, sub, type Vec2 } from '../sim'
import type { BoatState, PointOfSail, SimEventType } from '../sim'
import { FIXED_DT, type SimFrame } from '../sim/integrator'
import type { DrillCriteria, Gate, GapCode } from './schema'

/**
 * The pure drill evaluator — a LATCHED state machine that grades pass/fail from a
 * per-fixed-step sample stream (boat state + the sim events that fired that step),
 * never a scripted waypoint table. Fed via the `createSimulator` onStep seam at
 * 60 Hz, so gate crossings are caught at physics resolution (a swept segment), not
 * a coarse poll. Mirrors `scoreCheckpoint` (pure, exhaustive) and
 * `checkpointSessionReducer` (latch the first terminal status).
 */

export type DrillStatus = 'running' | 'passed' | 'failed'

/** One sample per fixed step: the post-step truth plus the events emitted that step. */
export interface DrillSample {
  readonly t: number
  readonly twa: number
  readonly pointOfSail: PointOfSail
  readonly pos: Vec2
  /** Boat speed over water, m/s. */
  readonly speed: number
  readonly luffing: boolean
  /** Sim events emitted during this step (tack_complete, no_go_entry, …). */
  readonly events: readonly SimEventType[]
}

/**
 * The ONE mapping from the sim's per-step truth (onStep `state` + `frame`, plus the
 * events drained since the last step) to a `DrillSample`. Exported so both the shipped
 * runner and integration tests exercise the same seam (MCR-499) — never re-implement it.
 */
export function drillSampleFromStep(
  state: BoatState,
  frame: SimFrame,
  events: readonly SimEventType[],
): DrillSample {
  return {
    t: state.t,
    twa: frame.twa,
    pointOfSail: pointOfSail(frame.twa),
    pos: state.pos,
    speed: Math.hypot(state.u, state.v),
    luffing: frame.luffing,
    events,
  }
}

export interface DrillEvalState {
  readonly status: DrillStatus
  readonly gap?: GapCode
  readonly elapsedS: number
  // --- internal working fields ---
  readonly startT: number | null
  readonly lastT: number | null
  /** hold-band: continuous sim-time in the target band. */
  readonly holdS: number
  /** cross-gate: last sample position, for swept-segment crossing. */
  readonly prevPos: Vec2 | null
  /** cross-gate: a controlled maneuver of the right kind has been confirmed. */
  readonly maneuverArmed: boolean
  /** cross-gate: the controlled window is open (maneuver fired, not yet recovered). */
  readonly windowOpen: boolean
  readonly windowDeadlineT: number | null
}

export const initialDrillEval = (): DrillEvalState => ({
  status: 'running',
  elapsedS: 0,
  startT: null,
  lastT: null,
  holdS: 0,
  prevPos: null,
  maneuverArmed: false,
  windowOpen: false,
  windowDeadlineT: null,
})

/** The minimal drill shape the evaluator needs (a `Drill` satisfies it structurally). */
export interface DrillSpec {
  readonly criteria: DrillCriteria
  readonly timeLimitS: number
}

const fail = (base: DrillEvalState, gap: GapCode, elapsedS: number): DrillEvalState => ({
  ...base,
  status: 'failed',
  gap,
  elapsedS,
})

/** Orientation of `c` relative to the directed segment a→b (>0 left, <0 right). */
const orient = (a: Vec2, b: Vec2, c: Vec2): number => (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x)

/** Do open segments p1p2 and p3p4 properly cross? (strict — a graze/touch does not count). */
const segmentsIntersect = (p1: Vec2, p2: Vec2, p3: Vec2, p4: Vec2): boolean => {
  const d1 = orient(p3, p4, p1)
  const d2 = orient(p3, p4, p2)
  const d3 = orient(p1, p2, p3)
  const d4 = orient(p1, p2, p4)
  return ((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0))
}

/** The boat path `from→to` crosses the gate in the required `through` direction. */
const crossesGate = (from: Vec2, to: Vec2, gate: Gate): boolean => {
  if (dot(sub(to, from), gate.through) <= 0) return false // wrong way (or not moving along the course)
  return segmentsIntersect(from, to, gate.a, gate.b)
}

function reduceHoldBand(
  criteria: Extract<DrillCriteria, { kind: 'hold-band' }>,
  sample: DrillSample,
  prev: DrillEvalState,
  startT: number,
  elapsedS: number,
): DrillEvalState {
  if (criteria.failOn.includes(sample.pointOfSail)) return fail(prev, 'drifted-to-no-go', elapsedS)
  const lastT = prev.lastT ?? sample.t
  const dt = Math.max(0, sample.t - lastT)
  const holdS = sample.pointOfSail === criteria.band ? prev.holdS + dt : 0
  if (holdS >= criteria.seconds) return { ...prev, status: 'passed', elapsedS, holdS, startT, lastT: sample.t }
  return { ...prev, status: 'running', elapsedS, holdS, startT, lastT: sample.t }
}

function reduceCrossGate(
  criteria: Extract<DrillCriteria, { kind: 'cross-gate' }>,
  sample: DrillSample,
  prev: DrillEvalState,
  startT: number,
  elapsedS: number,
): DrillEvalState {
  const rightMan: SimEventType = criteria.afterManeuver === 'tack' ? 'tack_complete' : 'jibe_complete'
  const wrongMan: SimEventType = criteria.afterManeuver === 'tack' ? 'jibe_complete' : 'tack_complete'

  // A maneuver of the wrong kind fails the attempt outright.
  if (sample.events.includes(wrongMan)) {
    return fail(prev, criteria.afterManeuver === 'tack' ? 'tried-to-jibe-not-tack' : 'tried-to-tack-not-jibe', elapsedS)
  }

  let armed = prev.maneuverArmed
  let windowOpen = prev.windowOpen
  let windowDeadlineT = prev.windowDeadlineT

  // Open the controlled window on the first right-kind maneuver.
  if (!armed && !windowOpen && sample.events.includes(rightMan)) {
    windowOpen = true
    windowDeadlineT = sample.t + criteria.controlledSteps * FIXED_DT
  }

  // While the window is open, arm on recovered control; fail if it never recovers.
  if (windowOpen && !armed) {
    const controlled = sample.speed >= criteria.minSpeed && sample.pointOfSail !== 'no-go' && !sample.luffing
    if (controlled) {
      armed = true
      windowOpen = false
    } else if (windowDeadlineT !== null && sample.t > windowDeadlineT) {
      return fail(prev, 'stalled-in-the-turn', elapsedS)
    }
  }

  // Swept-segment gate crossing (needs a previous position). A crossing while the
  // controlled window is still open (maneuver settling, not yet armed) is ignored,
  // not failed — the window resolves to armed or stalled. Only a crossing with NO
  // maneuver even attempted is `crossed-without-maneuvering`.
  if (prev.prevPos !== null && crossesGate(prev.prevPos, sample.pos, criteria.gate)) {
    if (armed) return { ...prev, status: 'passed', elapsedS, prevPos: sample.pos, maneuverArmed: armed }
    if (!windowOpen) return fail(prev, 'crossed-without-maneuvering', elapsedS)
  }

  return {
    ...prev,
    status: 'running',
    elapsedS,
    startT,
    lastT: sample.t,
    prevPos: sample.pos,
    maneuverArmed: armed,
    windowOpen,
    windowDeadlineT,
  }
}

export function drillEvalReducer(spec: DrillSpec, sample: DrillSample, prev: DrillEvalState): DrillEvalState {
  if (prev.status !== 'running') return prev // latch
  const startT = prev.startT ?? sample.t
  const elapsedS = sample.t - startT

  const next =
    spec.criteria.kind === 'hold-band'
      ? reduceHoldBand(spec.criteria, sample, prev, startT, elapsedS)
      : reduceCrossGate(spec.criteria, sample, prev, startT, elapsedS)

  // Time limit: enforced only if the criterion didn't already terminate this step.
  if (next.status === 'running' && elapsedS > spec.timeLimitS) {
    const gap: GapCode =
      spec.criteria.kind === 'cross-gate' && next.maneuverArmed ? 'maneuvered-but-missed-gate' : 'timed-out'
    return { ...next, status: 'failed', gap, elapsedS }
  }
  return next
}
