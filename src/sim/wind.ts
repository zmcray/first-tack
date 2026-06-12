import type { BoatState, Environment } from './types'
import { add, dot, scale, sub, vec, wrapAngle, type Vec2 } from './vec'

/** Unit vector the bow points along, world frame. */
export const forwardVec = (heading: number): Vec2 => vec(Math.sin(heading), Math.cos(heading))

/** Unit vector out the starboard beam, world frame. */
export const starboardVec = (heading: number): Vec2 => vec(Math.cos(heading), -Math.sin(heading))

/** Air velocity vector, world frame (wind blows TO the opposite of its FROM direction). */
export const windVelocity = (env: Environment): Vec2 =>
  scale(vec(Math.sin(env.windFromRad), Math.cos(env.windFromRad)), -env.windSpeedMs)

export const boatVelocityWorld = (state: BoatState): Vec2 =>
  add(scale(forwardVec(state.heading), state.u), scale(starboardVec(state.heading), state.v))

export interface RelativeWind {
  /** Flow speed (m/s). */
  readonly speed: number
  /** Signed angle the wind comes FROM, measured from the bow. + = starboard side. */
  readonly angleRad: number
}

/**
 * Apparent wind: true wind minus boat velocity, expressed in the body frame.
 */
export const apparentWind = (state: BoatState, env: Environment): RelativeWind => {
  const rel = sub(windVelocity(env), boatVelocityWorld(state))
  const fwd = dot(rel, forwardVec(state.heading))
  const stb = dot(rel, starboardVec(state.heading))
  // rel is the direction air MOVES; it comes FROM the opposite direction.
  return {
    speed: Math.hypot(fwd, stb),
    angleRad: Math.atan2(-stb, -fwd),
  }
}

/** True wind angle: signed angle from the bow to the wind's FROM direction. */
export const trueWindAngle = (state: BoatState, env: Environment): number =>
  wrapAngle(env.windFromRad - state.heading)

/** Velocity made good toward the wind source (positive = progress upwind). */
export const vmgUpwind = (state: BoatState, env: Environment): number => {
  const from = vec(Math.sin(env.windFromRad), Math.cos(env.windFromRad))
  return dot(boatVelocityWorld(state), from)
}
