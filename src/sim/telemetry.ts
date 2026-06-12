import type { BoatState, Controls, Environment, SimParams } from './types'
import { sailForce } from './forces'
import { apparentWind, trueWindAngle } from './wind'
import { toRad, wrapAngle } from './vec'

/**
 * Telemetry event schema. Designed in from day 1 (PRD: M3 dependency).
 * The sim observes the sailor; in M3 these events feed the tutor and the
 * spaced-repetition queue. Names are stable API: changing one is a breaking
 * change for every lesson and drill that subscribes to it.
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

export const pointOfSail = (twaRad: number): PointOfSail => {
  const a = Math.abs(twaRad)
  if (a < NO_GO_HALF_ANGLE_RAD) return 'no-go'
  if (a < toRad(60)) return 'close-hauled'
  if (a < toRad(80)) return 'close-reach'
  if (a < toRad(110)) return 'beam-reach'
  if (a < toRad(150)) return 'broad-reach'
  return 'run'
}

interface DetectorState {
  luffing: boolean
  inNoGo: boolean
  pos: PointOfSail
  twaSign: number
  initialized: boolean
}

export interface TelemetryDetector {
  update(state: BoatState, controls: Controls, env: Environment, params: SimParams): void
  subscribe(listener: SimEventListener): () => void
  /** Events observed so far, oldest first (bounded ring buffer). */
  readonly events: readonly SimEvent[]
}

const RING_LIMIT = 512
const MIN_WIND_FOR_LUFF = 0.5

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
      return events
    },
    subscribe(listener) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    update(state, controls, env, params) {
      const twa = trueWindAngle(state, env)
      const apparent = apparentWind(state, env)
      const main = sailForce(apparent, controls.mainSheet, params.main, params.rhoAir, state.heel)
      const jib = sailForce(apparent, controls.jibSheet, params.jib, params.rhoAir, state.heel)

      const luffing = env.windSpeedMs > MIN_WIND_FOR_LUFF && main.luffing && jib.luffing
      const inNoGo = Math.abs(twa) < NO_GO_HALF_ANGLE_RAD
      const pos = pointOfSail(twa)
      const sign = twa === 0 ? d.twaSign : Math.sign(twa)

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

      if (inNoGo && !d.inNoGo) emit({ type: 'no_go_entry', t: state.t, data: { twaDeg: (twa * 180) / Math.PI } })
      if (!inNoGo && d.inNoGo) emit({ type: 'no_go_exit', t: state.t, data: { twaDeg: (twa * 180) / Math.PI } })

      if (sign !== 0 && d.twaSign !== 0 && sign !== d.twaSign) {
        // The wind crossed the centerline: through the bow = tack, through the stern = jibe.
        const crossedBow = Math.abs(wrapAngle(twa)) < Math.PI / 2
        emit({
          type: crossedBow ? 'tack_complete' : 'jibe_complete',
          t: state.t,
          data: { twaDeg: (twa * 180) / Math.PI },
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
