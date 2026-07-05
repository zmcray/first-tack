import type { SimFrame } from './integrator'
import type { BoatState, Environment } from './types'
import { toDeg, toRad, wrapAngle } from './vec'

/**
 * Telemetry event schema. Designed in from day 1 (PRD: M3 dependency).
 * The sim observes the sailor; in M3 these events feed the tutor and the
 * spaced-repetition queue. Names are stable API: changing one is a breaking
 * change for every lesson and drill that subscribes to it.
 *
 * Semantics note: a tack/jibe is detected when the wind crosses the boat's
 * centerline (TWA sign flip). In this model the boom side follows the wind
 * side instantly, so every crossing IS a boom crossing ... including an
 * accidental jibe while sailing by the lee, which is exactly the teaching
 * moment the tutor wants. A pure wind shift across the bow/stern (M4+
 * conditions) would also register; revisit when shifting wind ships.
 */
export type SimEventType =
  | 'luff_start'
  | 'luff_end'
  | 'no_go_entry'
  | 'no_go_exit'
  | 'tack_complete'
  | 'jibe_complete'
  | 'point_of_sail_change'

export type PointOfSail =
  | 'no-go'
  | 'close-hauled'
  | 'close-reach'
  | 'beam-reach'
  | 'broad-reach'
  | 'run'

export interface SimEvent {
  readonly type: SimEventType
  /** Simulation time, seconds. */
  readonly t: number
  readonly data?: Readonly<Record<string, number | string>>
}

export type SimEventListener = (event: SimEvent) => void

export const NO_GO_HALF_ANGLE_RAD = toRad(40)
const CLOSE_HAULED_MAX = toRad(60)
const CLOSE_REACH_MAX = toRad(80)
const BEAM_REACH_MAX = toRad(110)
const BROAD_REACH_MAX = toRad(150)

export const pointOfSail = (twaRad: number): PointOfSail => {
  const a = Math.abs(twaRad)
  if (a < NO_GO_HALF_ANGLE_RAD) return 'no-go'
  if (a < CLOSE_HAULED_MAX) return 'close-hauled'
  if (a < CLOSE_REACH_MAX) return 'close-reach'
  if (a < BEAM_REACH_MAX) return 'beam-reach'
  if (a < BROAD_REACH_MAX) return 'broad-reach'
  return 'run'
}

/** The wind must settle this far onto the new side before a tack/jibe fires.
 *  Hysteresis, not a delay: a committed maneuver sails well past it in a step
 *  or two, while a helm wobble across dead ahead/astern never reaches it. */
const CROSSING_COMMIT_RAD = toRad(8)

interface DetectorState {
  luffing: boolean
  inNoGo: boolean
  pos: PointOfSail
  /** Sign of the side of the boat the wind last SETTLED on (0 = not yet committed). */
  twaSign: number
  initialized: boolean
}

export interface TelemetryDetector {
  /** Observe one completed step. `frame` is the SimFrame that drove it. */
  update(state: BoatState, env: Environment, frame: SimFrame): void
  subscribe(listener: SimEventListener): () => void
  /** Snapshot copy of events observed so far, oldest first (bounded). */
  readonly events: readonly SimEvent[]
}

const RING_LIMIT = 512

export const createTelemetry = (): TelemetryDetector => {
  const listeners = new Set<SimEventListener>()
  const events: SimEvent[] = []
  const d: DetectorState = { luffing: false, inNoGo: false, pos: 'run', twaSign: 0, initialized: false }

  const emit = (event: SimEvent) => {
    events.push(event)
    if (events.length > RING_LIMIT) events.shift()
    for (const l of listeners) l(event)
  }

  return {
    get events() {
      // Copy on read: consumers cannot corrupt the detector's history.
      return [...events]
    },
    subscribe(listener) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    update(state, _env, frame) {
      const { twa, luffing } = frame
      const inNoGo = Math.abs(twa) < NO_GO_HALF_ANGLE_RAD
      const pos = pointOfSail(twa)
      // A side only counts once the wind is CROSSING_COMMIT_RAD past the
      // centerline; inside the band we keep the previously committed side.
      const committable =
        Math.abs(twa) > CROSSING_COMMIT_RAD && Math.PI - Math.abs(twa) > CROSSING_COMMIT_RAD
      const sign = committable ? Math.sign(twa) : d.twaSign

      if (!d.initialized) {
        d.luffing = luffing
        d.inNoGo = inNoGo
        d.pos = pos
        d.twaSign = sign
        d.initialized = true
        return
      }

      if (luffing && !d.luffing) emit({ type: 'luff_start', t: state.t })
      if (!luffing && d.luffing) emit({ type: 'luff_end', t: state.t })

      if (inNoGo && !d.inNoGo) emit({ type: 'no_go_entry', t: state.t, data: { twaDeg: toDeg(twa) } })
      if (!inNoGo && d.inNoGo) emit({ type: 'no_go_exit', t: state.t, data: { twaDeg: toDeg(twa) } })

      if (sign !== 0 && d.twaSign !== 0 && sign !== d.twaSign) {
        // The wind crossed the centerline: through the bow = tack, through the stern = jibe.
        const crossedBow = Math.abs(wrapAngle(twa)) < Math.PI / 2
        emit({
          type: crossedBow ? 'tack_complete' : 'jibe_complete',
          t: state.t,
          data: { twaDeg: toDeg(twa) },
        })
      }

      if (pos !== d.pos) {
        emit({ type: 'point_of_sail_change', t: state.t, data: { from: d.pos, to: pos } })
      }

      d.luffing = luffing
      d.inNoGo = inNoGo
      d.pos = pos
      d.twaSign = sign
    },
  }
}
