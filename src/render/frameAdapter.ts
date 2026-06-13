import type { BoatState, Vec2 } from '../sim'

/**
 * Sim -> Three.js coordinate adapter. Pure functions, unit-tested on compass
 * cases, because frame-convention sign errors are this project's named bug
 * class (MCR-167 review). Any sign fix happens HERE plus its test, never
 * inline at a render call site.
 *
 * Sim world frame:  X = east, Y = north; heading 0 = north, POSITIVE CLOCKWISE.
 * Three world frame: right-handed, Y up. We adopt:
 *   - east  (sim +X) -> three +X
 *   - north (sim +Y) -> three -Z      (north points "into" the scene)
 *   - boat at heading 0 faces three -Z (north)
 *
 *        three -Z (north)
 *              |
 *   three -X --+-- three +X (east)
 *              |
 *        three +Z (south)
 *
 * Applied as a nested group hierarchy so the rotations never couple through
 * Euler order: position group -> yaw group (rot Y) -> heel group (rot Z) -> rig.
 */

/**
 * World position (east=x, north=y) to three world [x, y-up=0, z]. North -> -Z.
 * `0 - n` rather than `-n` so a zero coordinate is +0, never -0 (which would
 * otherwise leak into Three.js transforms and strict equality checks).
 */
export const simPositionToThree = (pos: Vec2): readonly [number, number, number] => [
  pos.x,
  0,
  0 - pos.y,
]

/**
 * Compass heading (rad, 0 = north, + clockwise) to a three yaw about +Y.
 * Check: heading +pi/2 (east) must face three +X. Rotating the heading-0
 * forward (-Z) about +Y by -heading lands it on +X at heading pi/2. So yaw =
 * -heading.
 */
export const headingToThreeYaw = (heading: number): number => 0 - heading

/**
 * Heel (rad, + = starboard rail down) to a roll about the boat's longitudinal
 * (local Z) axis, applied in the heel group. In that local frame starboard is
 * +X; a rotation about +Z by phi sends (+X) to (cos phi, sin phi), so the
 * starboard rail drops (y < 0) only when phi < 0. Hence roll = -heel.
 */
export const heelToThreeRoll = (heel: number): number => 0 - heel

/** Convenience bundle for a whole boat pose, all in three conventions. */
export interface BoatPose {
  readonly position: readonly [number, number, number]
  readonly yaw: number
  readonly roll: number
}

export const boatPose = (state: BoatState): BoatPose => ({
  position: simPositionToThree(state.pos),
  yaw: headingToThreeYaw(state.heading),
  roll: heelToThreeRoll(state.heel),
})
