import type { Vec2 } from '../sim'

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

/**
 * Wind FROM-direction (compass rad, 0 = from north, + clockwise) to a three yaw
 * about +Y for a WORLD-anchored cue. The wind's FROM azimuth lives in the same
 * convention as boat heading, so it maps to a three yaw exactly as
 * headingToThreeYaw does. Both heading-independent wind cues use this single
 * helper; which way the cue points is decided by ITS geometry's forward axis,
 * NOT by this function:
 *   - the no-go wedge's bisector is built along local -Z, so this yaw aims it
 *     AT the wind source (upwind);
 *   - the true-wind arrow's tip is built along local +Z, so the same yaw points
 *     it DOWNWIND (flying with the wind).
 * Do not "fix" one consumer by negating here ... that flips the other 180°. Kept
 * distinct from headingToThreeYaw so the wind-cue intent is explicit and
 * independently tested. `0 - n` keeps a zero input at +0, never -0.
 */
export const windFromToThreeYaw = (windFromRad: number): number => 0 - windFromRad

/**
 * Bow-relative wind angle (rad, + = wind FROM the starboard side — the sign
 * convention of SimFrame.apparent.angleRad and frame.twa) to a three yaw about
 * +Y for an arrow parented UNDER the boat's yaw group. That group already
 * carries heading, so this contributes only the bow-relative part. In the local
 * frame the bow is -Z and starboard is +X; a -Z-forward arrow rotated about +Y
 * by -angle swings toward +X for a positive angle, so the arrow points at the
 * side the wind blows from. `0 - n` keeps a zero input at +0, never -0.
 */
export const apparentBowAngleToLocalYaw = (angleRad: number): number => 0 - angleRad
