import { clamp, wrapAngle, type BoatState } from '../sim'

/**
 * Fixed-timestep render interpolation (MCR-494, "Fix Your Timestep").
 *
 * Physics steps at a fixed 60 Hz while rAF fires at the display's refresh
 * rate; on a 120 Hz panel tick() alternates 0-step and 1-step frames, so
 * drawing `sim.state` directly freezes the boat every other frame. Blending
 * `prev + alpha * (curr - prev)` at `alpha = accumulator / FIXED_DT` recovers
 * smooth motion. Only the fields the render layer poses from are blended
 * (pos, heading, heel); the rest mirror the current state.
 */

/**
 * Mutable BoatState the loop reuses every frame — no per-frame allocation.
 * Structurally a BoatState so it can drive boatView.update directly.
 */
export interface BlendedPose {
  pos: { x: number; y: number }
  heading: number
  heel: number
  u: number
  v: number
  r: number
  helmTrim: number
  t: number
}

export const createBlendedPose = (): BlendedPose => ({
  pos: { x: 0, y: 0 },
  heading: 0,
  heel: 0,
  u: 0,
  v: 0,
  r: 0,
  helmTrim: 0,
  t: 0,
})

export const lerp = (a: number, b: number, t: number): number => a + (b - a) * t

/**
 * Wrap-aware angle lerp: always takes the SHORT way around, so a heading
 * blend across the ±π seam (e.g. 175° → -175°) passes through 180° instead
 * of whipping the long way through 0°.
 */
export const lerpAngle = (a: number, b: number, t: number): number => wrapAngle(a + wrapAngle(b - a) * t)

/**
 * Blend the render-relevant fields of two sim states into `out` at blend
 * factor `alpha` (clamped to [0, 1]; 0 = prev, 1 = curr). Returns `out`.
 */
export const blendPose = (prev: BoatState, curr: BoatState, alpha: number, out: BlendedPose): BlendedPose => {
  const t = clamp(alpha, 0, 1)
  out.pos.x = lerp(prev.pos.x, curr.pos.x, t)
  out.pos.y = lerp(prev.pos.y, curr.pos.y, t)
  out.heading = lerpAngle(prev.heading, curr.heading, t)
  out.heel = lerp(prev.heel, curr.heel, t)
  // Non-posed fields mirror the current step (HUD/frame consumers read the
  // sim directly; these just keep the blended object a valid BoatState).
  out.u = curr.u
  out.v = curr.v
  out.r = curr.r
  out.helmTrim = curr.helmTrim
  // Presentation motion (waves, sail flutter) is driven by sim time, so time
  // must interpolate too or 120 Hz displays repeat each 60 Hz physics sample.
  out.t = lerp(prev.t, curr.t, t)
  return out
}
