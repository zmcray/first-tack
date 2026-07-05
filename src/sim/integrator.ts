import { boomRender, MIN_WIND_FOR_LUFF, netForces, type NetForces } from './forces'
import type { BoatState, Controls, Environment, RigPose, SimParams } from './types'
import { apparentWind, forwardVec, starboardVec, trueWindAngle, type RelativeWind } from './wind'
import { add, clamp, scale, wrapAngle } from './vec'

export const FIXED_DT = 1 / 60

const GRAVITY = 9.81

/**
 * Point-of-sail heel weighting, 1 .. 0, by |TWA|. Full forward of and up to a
 * beam reach (`startRad`), fading linearly to zero by a deep broad reach
 * (`endRad`). This is what keeps the boat from heeling on a run with the sails
 * sheeted in: downwind the apparent flow drives the boat forward, not over, so
 * the (simplified, stall-heavy) sail side force should no longer roll it. Pure
 * + clamped, so it is unit-testable on its own.
 */
export const heelPointOfSailFactor = (twaRad: number, startRad: number, endRad: number): number => {
  const a = Math.abs(twaRad)
  if (a <= startRad) return 1
  if (a >= endRad) return 0
  return (endRad - a) / (endRad - startRad)
}

/**
 * Everything the dynamics derive from one (state, controls, env) triple.
 * Computed ONCE per step and shared by the integrator, the telemetry
 * detector, and the readouts ... a single code path so the HUD, the events,
 * and the motion can never disagree about the same instant.
 */
export interface SimFrame {
  readonly apparent: RelativeWind
  /** True wind angle, signed (+ = wind from starboard). */
  readonly twa: number
  readonly net: NetForces
  /** The one luffing definition: both sails luffing AND enough wind to matter. */
  readonly luffing: boolean
  /** Signed spar rest angles for the renderer, from the same boom math. */
  readonly rig: RigPose
}

export const computeFrame = (
  state: BoatState,
  controls: Controls,
  env: Environment,
  params: SimParams,
): SimFrame => {
  const apparent = apparentWind(state, env)
  const net = netForces(state, controls, apparent, params)
  return {
    apparent,
    twa: trueWindAngle(state, env),
    net,
    luffing: env.windSpeedMs > MIN_WIND_FOR_LUFF && net.main.luffing && net.jib.luffing,
    rig: {
      mainBoomRad: boomRender(apparent, controls.mainSheet, params.main),
      jibBoomRad: boomRender(apparent, controls.jibSheet, params.jib),
    },
  }
}

/**
 * Advance the boat one fixed timestep. Pure function: same inputs, same
 * output, bit for bit. Semi-implicit Euler: velocities integrate first,
 * then pose integrates from the NEW velocities.
 *
 * Body-frame rigid-body equations include the kinematic transport terms
 * (u' = Fx/m + v*r, v' = Fy/m - u*r) so the boat carries momentum
 * correctly through turns.
 */
export const step = (
  state: BoatState,
  controls: Controls,
  env: Environment,
  params: SimParams,
  dt: number = FIXED_DT,
  frame: SimFrame = computeFrame(state, controls, env, params),
): BoatState => {
  const { force, moment, sailSideForce } = frame.net

  const u = state.u + (force.x / params.massKg + state.v * state.r) * dt
  const v = state.v + (force.y / params.massKg - state.u * state.r) * dt
  const r = state.r + (moment / params.yawInertia) * dt

  const heading = wrapAngle(state.heading + r * dt)
  const velocityWorld = add(scale(forwardVec(heading), u), scale(starboardVec(heading), v))
  const pos = add(state.pos, scale(velocityWorld, dt))

  const rightingPerRad = params.massKg * GRAVITY * params.gmMeters
  // Weight the heeling force by point of sail so a run with the sails in stays
  // upright; reaches and upwind are unchanged (factor 1 at/forward of the beam).
  const heelForce =
    sailSideForce * heelPointOfSailFactor(frame.twa, params.heelFalloffStartRad, params.heelFalloffEndRad)
  const heelTarget = clamp(
    Math.atan2(heelForce * params.ceHeightM, rightingPerRad),
    -params.heelMaxRad,
    params.heelMaxRad,
  )
  const heel = state.heel + (heelTarget - state.heel) * Math.min(1, dt / params.heelTauS)

  // Helm trim absorbs the steady passive yaw moment (see BoatState.helmTrim):
  // same first-order lag shape as heel above, toward the CURRENT passive moment.
  const helmTrim =
    state.helmTrim + (frame.net.trimTargetMoment - state.helmTrim) * Math.min(1, dt / params.helmTrimTauS)

  return { pos, heading, u, v, r, heel, helmTrim, t: state.t + dt }
}

export const initialState = (overrides: Partial<BoatState> = {}): BoatState => ({
  pos: { x: 0, y: 0 },
  heading: 0,
  u: 0,
  v: 0,
  r: 0,
  heel: 0,
  helmTrim: 0,
  t: 0,
  ...overrides,
})
