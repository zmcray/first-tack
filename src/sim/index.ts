import { computeFrame, FIXED_DT, initialState, step, type SimFrame } from './integrator'
import { DEFAULT_PARAMS } from './params'
import { createTelemetry, type SimEventListener, type TelemetryDetector } from './telemetry'
import type { BoatState, Controls, Environment, Readouts, SimParams } from './types'
import { sampleConditions, type ConditionSample, type ConditionsMode } from './conditions'
import { vmgUpwind } from './wind'
import { msToKnots, toDeg } from './vec'

// The public seam (MCR-480): createSimulator plus the domain vocabulary
// consumers actually bind to — the shared types/vec math, the fixed-step
// constants, and the point-of-sail classification. Physics internals
// (foil, forces, wind resolution, telemetry construction) stay inside sim/.
export * from './types'
export * from './vec'
export { initialState, FIXED_DT, type SimFrame } from './integrator'
export {
  pointOfSail,
  NO_GO_HALF_ANGLE_RAD,
  type SimEvent,
  type SimEventType,
  type PointOfSail,
} from './telemetry'
export { sampleConditions, type ConditionSample, type ConditionsMode } from './conditions'

export interface SimulatorOptions {
  readonly params?: SimParams
  readonly initial?: Partial<BoatState>
  readonly controls?: Partial<Controls>
  readonly env?: Partial<Environment>
  /** Opt-in M4+ variable conditions. Defaults to steady for v1 lessons/drills. */
  readonly conditionsMode?: ConditionsMode
  /**
   * Observe every FIXED physics step (60 Hz), with the post-step state and the
   * frame that drove it — the seam the drill evaluator (MCR-172) grades through.
   * Invoked right after telemetry, so it sees the same per-step truth the events
   * do. Absent by default (free-sail / SimCanvas pass nothing); a pure addition.
   */
  readonly onStep?: (state: BoatState, frame: SimFrame) => void
}

export interface Simulator {
  readonly state: BoatState
  /**
   * The state BEFORE the most recent fixed step (equal to `state` until the
   * first step runs). With `alpha()` this is the render layer's seam for
   * fixed-timestep interpolation ("Fix Your Timestep"): draw
   * `prev + alpha * (curr - prev)` so motion stays smooth on displays whose
   * refresh rate is not a multiple of the 60 Hz physics rate (MCR-494).
   */
  readonly prevState: BoatState
  readonly controls: Controls
  readonly env: Environment
  readonly conditionsMode: ConditionsMode
  readonly conditions: ConditionSample
  readonly params: SimParams
  readonly telemetry: TelemetryDetector
  setControls(partial: Partial<Controls>): void
  setEnvironment(partial: Partial<Environment>): void
  setConditionsMode(mode: ConditionsMode): void
  /** Advance by wall-clock seconds; physics runs in fixed FIXED_DT steps. */
  tick(wallDtSeconds: number): void
  /** Advance exactly n fixed steps (headless/test convenience). */
  stepN(n: number): void
  /**
   * Fraction of a fixed step left in the accumulator after the last tick(),
   * in [0, 1) — the blend factor for rendering between prevState and state.
   */
  alpha(): number
  onEvent(listener: SimEventListener): () => void
  /**
   * The last computed SimFrame ... the render layer's single source of truth
   * for boom pose, luffing, apparent wind. Lazily computes one if no step has
   * run yet, so the very first render frame is never empty.
   */
  frame(): SimFrame
  readouts(): Readouts
}

const DEFAULT_CONTROLS: Controls = { rudder: 0, mainSheet: 0.5, jibSheet: 0.5 }
const DEFAULT_ENV: Environment = { windSpeedMs: 6, windFromRad: 0 }

/**
 * Largest wall-clock delta a single tick() will simulate. A backgrounded
 * tab resuming after minutes must not run thousands of catch-up steps
 * (spiral of death); the world simply pauses while unobserved.
 */
const MAX_TICK_SECONDS = 0.25

export const createSimulator = (options: SimulatorOptions = {}): Simulator => {
  const params = options.params ?? DEFAULT_PARAMS
  let state = initialState(options.initial)
  let controls: Controls = { ...DEFAULT_CONTROLS, ...options.controls }
  let baseEnv: Environment = { ...DEFAULT_ENV, ...options.env }
  let conditionsMode: ConditionsMode = options.conditionsMode ?? 'steady'
  let conditions = sampleConditions(conditionsMode, baseEnv, state.t)
  let prevState = state // state before the most recent fixed step (render blend seam)
  let accumulator = 0
  let lastFrame: SimFrame | null = null
  const telemetry = createTelemetry()

  const advance = () => {
    prevState = state
    conditions = sampleConditions(conditionsMode, baseEnv, state.t)
    // One frame drives the step, the telemetry, and the readouts: the
    // motion, the events, and the HUD can never disagree.
    const frame = computeFrame(state, controls, conditions.environment, params)
    state = step(state, controls, conditions.environment, params, FIXED_DT, frame)
    telemetry.update(state, conditions.environment, frame)
    lastFrame = frame
    // Per-fixed-step observer (drill grading). After telemetry so an onStep
    // consumer sees the same step the events were emitted from.
    options.onStep?.(state, frame)
  }

  return {
    get state() {
      return state
    },
    get prevState() {
      return prevState
    },
    get controls() {
      return controls
    },
    get env() {
      return conditions.environment
    },
    get conditionsMode() {
      return conditionsMode
    },
    get conditions() {
      return conditions
    },
    params,
    telemetry,
    setControls(partial) {
      controls = { ...controls, ...partial }
    },
    setEnvironment(partial) {
      baseEnv = { ...baseEnv, ...partial }
      conditions = sampleConditions(conditionsMode, baseEnv, state.t)
      lastFrame = null
    },
    setConditionsMode(mode) {
      conditionsMode = mode
      conditions = sampleConditions(conditionsMode, baseEnv, state.t)
      lastFrame = null
    },
    tick(wallDtSeconds) {
      if (!Number.isFinite(wallDtSeconds) || wallDtSeconds <= 0) return
      accumulator += Math.min(wallDtSeconds, MAX_TICK_SECONDS)
      while (accumulator >= FIXED_DT) {
        advance()
        accumulator -= FIXED_DT
      }
    },
    stepN(n) {
      for (let i = 0; i < n; i++) advance()
    },
    alpha() {
      return accumulator / FIXED_DT
    },
    onEvent(listener) {
      return telemetry.subscribe(listener)
    },
    frame(): SimFrame {
      return lastFrame ?? computeFrame(state, controls, conditions.environment, params)
    },
    readouts(): Readouts {
      const frame = lastFrame ?? computeFrame(state, controls, conditions.environment, params)
      const speed = Math.hypot(state.u, state.v)
      return {
        speedKn: msToKnots(speed),
        headingDeg: toDeg(state.heading),
        heelDeg: toDeg(state.heel),
        leewayDeg: speed > 0.1 ? toDeg(Math.atan2(state.v, state.u)) : 0,
        twaDeg: toDeg(frame.twa),
        twsKn: msToKnots(conditions.environment.windSpeedMs),
        awaDeg: toDeg(frame.apparent.angleRad),
        awsKn: msToKnots(frame.apparent.speed),
        vmgKn: msToKnots(vmgUpwind(state, conditions.environment)),
        luffing: frame.luffing,
      }
    },
  }
}
