import { FIXED_DT, initialState, step } from './integrator'
import { DEFAULT_PARAMS } from './params'
import { createTelemetry, type SimEventListener, type TelemetryDetector } from './telemetry'
import type { BoatState, Controls, Environment, Readouts, SimParams } from './types'
import { apparentWind, trueWindAngle, vmgUpwind } from './wind'
import { msToKnots, toDeg } from './vec'
import { sailForce } from './forces'

export * from './types'
export * from './vec'
export { apparentWind, trueWindAngle, vmgUpwind, forwardVec, starboardVec, windVelocity, boatVelocityWorld } from './wind'
export { flatPlate, liftingFoil, dynamicPressure, SAIL_PROFILE, KEEL_PROFILE, type FoilProfile, type FoilCoeffs } from './foil'
export { sailForce, keelForce, netForces } from './forces'
export { step, initialState, FIXED_DT } from './integrator'
export { DEFAULT_PARAMS } from './params'
export {
  createTelemetry,
  pointOfSail,
  NO_GO_HALF_ANGLE_RAD,
  type SimEvent,
  type SimEventType,
  type SimEventListener,
  type PointOfSail,
  type TelemetryDetector,
} from './telemetry'

export interface SimulatorOptions {
  readonly params?: SimParams
  readonly initial?: Partial<BoatState>
  readonly controls?: Partial<Controls>
  readonly env?: Partial<Environment>
}

export interface Simulator {
  readonly state: BoatState
  readonly controls: Controls
  readonly env: Environment
  readonly params: SimParams
  readonly telemetry: TelemetryDetector
  setControls(partial: Partial<Controls>): void
  setEnvironment(partial: Partial<Environment>): void
  /** Advance by wall-clock seconds; physics runs in fixed FIXED_DT steps. */
  tick(wallDtSeconds: number): void
  /** Advance exactly n fixed steps (headless/test convenience). */
  stepN(n: number): void
  onEvent(listener: SimEventListener): () => void
  readouts(): Readouts
}

const DEFAULT_CONTROLS: Controls = { rudder: 0, mainSheet: 0.5, jibSheet: 0.5 }
const DEFAULT_ENV: Environment = { windSpeedMs: 6, windFromRad: 0 }

export const createSimulator = (options: SimulatorOptions = {}): Simulator => {
  const params = options.params ?? DEFAULT_PARAMS
  let state = initialState(options.initial)
  let controls: Controls = { ...DEFAULT_CONTROLS, ...options.controls }
  let env: Environment = { ...DEFAULT_ENV, ...options.env }
  let accumulator = 0
  const telemetry = createTelemetry()

  const advance = () => {
    state = step(state, controls, env, params, FIXED_DT)
    telemetry.update(state, controls, env, params)
  }

  return {
    get state() {
      return state
    },
    get controls() {
      return controls
    },
    get env() {
      return env
    },
    params,
    telemetry,
    setControls(partial) {
      controls = { ...controls, ...partial }
    },
    setEnvironment(partial) {
      env = { ...env, ...partial }
    },
    tick(wallDtSeconds) {
      accumulator += Math.max(0, wallDtSeconds)
      while (accumulator >= FIXED_DT) {
        advance()
        accumulator -= FIXED_DT
      }
    },
    stepN(n) {
      for (let i = 0; i < n; i++) advance()
    },
    onEvent(listener) {
      return telemetry.subscribe(listener)
    },
    readouts(): Readouts {
      const apparent = apparentWind(state, env)
      const twa = trueWindAngle(state, env)
      const speed = Math.hypot(state.u, state.v)
      const main = sailForce(apparent, controls.mainSheet, params.main, params.rhoAir, state.heel)
      const jib = sailForce(apparent, controls.jibSheet, params.jib, params.rhoAir, state.heel)
      return {
        speedKn: msToKnots(speed),
        headingDeg: toDeg(state.heading),
        heelDeg: toDeg(state.heel),
        leewayDeg: speed > 0.1 ? toDeg(Math.atan2(state.v, state.u)) : 0,
        twaDeg: toDeg(twa),
        twsKn: msToKnots(env.windSpeedMs),
        awaDeg: toDeg(apparent.angleRad),
        awsKn: msToKnots(apparent.speed),
        vmgKn: msToKnots(vmgUpwind(state, env)),
        luffing: main.luffing && jib.luffing,
      }
    },
  }
}
