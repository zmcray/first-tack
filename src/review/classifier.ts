import type { PointOfSail } from '../sim'
import type { MistakeKind } from './schema'

/**
 * Pure sim-mistake classifier (MCR-176). Raw `SimEvent`s are sparse one-shot transitions
 * (`no_go_entry` fires once, then silence) — nothing arrives AT the dwell-threshold moment,
 * so an event-only reducer never fires in production. Instead this reduces over the PER-STEP
 * sample fed via the simulator's `onStep` seam (the same per-fixed-step truth the drill
 * evaluator grades on), accumulating continuous sim-time exactly like `reduceHoldBand`.
 *
 *   pinching      = sustained no-go WHILE luffing (the co-occurrence is the intent guard —
 *                   a boat pointing high but still driving never luffs, so it never flags;
 *                   only a genuine stall in irons does).
 *   sustained-luff = sustained luffing OUTSIDE the no-go zone (over/under-trim on a reach).
 *
 * One mistake per episode, latched until recovery; the episode start time gives a stable id.
 */

/** The slice of per-step sim truth the classifier needs (a `DrillSample` satisfies it). */
export interface ClassifierSample {
  /** Sim time, seconds. */
  readonly t: number
  readonly pointOfSail: PointOfSail
  readonly luffing: boolean
}

export interface Mistake {
  readonly kind: MistakeKind
  /** Sim time of detection. */
  readonly t: number
  /** Sim time the episode began — makes the incident id stable per episode. */
  readonly episodeStartT: number
}

/** Continuous sim-seconds of a stall before it counts as a mistake (tuned live). */
export const PINCH_DWELL_S = 2.0
/** Continuous sim-seconds of luffing on a reach before it counts (tuned live). */
export const LUFF_DWELL_S = 2.5
/**
 * Continuous sim-seconds of the SAME stall episode before it escalates to `in-irons`.
 * Must exceed PINCH_DWELL_S plus the nudge cooldown (8s) WITH MARGIN: the escalation is
 * latched once per episode, so an offer that lands inside the cooldown is swallowed by
 * the throttle and the learner sits head-to-wind in silence (observed live at 10.0).
 */
export const IN_IRONS_DWELL_S = 12.0

export interface ClassifierState {
  readonly lastT: number | null
  readonly pinchDwellS: number
  readonly pinchEmitted: boolean
  readonly ironsEmitted: boolean
  readonly pinchStartT: number | null
  readonly luffDwellS: number
  readonly luffEmitted: boolean
  readonly luffStartT: number | null
}

export const initialClassifier = (): ClassifierState => ({
  lastT: null,
  pinchDwellS: 0,
  pinchEmitted: false,
  ironsEmitted: false,
  pinchStartT: null,
  luffDwellS: 0,
  luffEmitted: false,
  luffStartT: null,
})

/** The stable incident id for a mistake: `${kind}@${episodeStartT}` (distinct per episode). */
export const mistakeIncidentId = (m: Mistake): string => `${m.kind}@${m.episodeStartT}`

/**
 * Reduce one per-step sample. Returns the next state and at most one mistake (the two
 * conditions are mutually exclusive on `pointOfSail`, so a step emits at most one). `lastT`
 * is seeded from the first sample, so a non-zero starting clock (free-sail pre-rolls) never
 * fabricates dwell.
 */
export function classifierReducer(
  state: ClassifierState,
  sample: ClassifierSample,
): { state: ClassifierState; mistake: Mistake | null } {
  const lastT = state.lastT ?? sample.t
  const dt = Math.max(0, sample.t - lastT)
  const inNoGo = sample.pointOfSail === 'no-go'
  const pinching = inNoGo && sample.luffing
  const luffingReach = sample.luffing && !inNoGo

  let { pinchDwellS, pinchEmitted, ironsEmitted, pinchStartT, luffDwellS, luffEmitted, luffStartT } = state
  let mistake: Mistake | null = null

  if (pinching) {
    if (pinchStartT === null) pinchStartT = sample.t
    pinchDwellS += dt
    if (!pinchEmitted && pinchDwellS >= PINCH_DWELL_S) {
      mistake = { kind: 'pinching', t: sample.t, episodeStartT: pinchStartT }
      pinchEmitted = true
    } else if (!ironsEmitted && pinchDwellS >= IN_IRONS_DWELL_S) {
      // Escalation: the SAME stall episode has outlived the reflective pinch prompt —
      // the boat is parked in irons. One escalation per episode, same episodeStartT.
      mistake = { kind: 'in-irons', t: sample.t, episodeStartT: pinchStartT }
      ironsEmitted = true
    }
  } else {
    // Recovery: the pinch episode resets, so the next sustained stall is a NEW episode.
    pinchDwellS = 0
    pinchEmitted = false
    ironsEmitted = false
    pinchStartT = null
  }

  if (luffingReach) {
    if (luffStartT === null) luffStartT = sample.t
    luffDwellS += dt
    if (!luffEmitted && mistake === null && luffDwellS >= LUFF_DWELL_S) {
      mistake = { kind: 'sustained-luff', t: sample.t, episodeStartT: luffStartT }
      luffEmitted = true
    }
  } else {
    luffDwellS = 0
    luffEmitted = false
    luffStartT = null
  }

  return {
    state: { lastT: sample.t, pinchDwellS, pinchEmitted, ironsEmitted, pinchStartT, luffDwellS, luffEmitted, luffStartT },
    mistake,
  }
}
