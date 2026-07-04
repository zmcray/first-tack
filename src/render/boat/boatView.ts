import type { BoatState, Controls, SimFrame } from '../../sim'
import { headingToThreeYaw, heelToThreeRoll, simPositionToThree } from '../frameAdapter'
import type { BoatRig } from './rigContract'

/**
 * Binds a BoatRig to the sim each frame: the one place physics becomes visible
 * motion. Every value comes from the sim's authoritative SimFrame / state, never
 * recomputed here (MCR-167's "one frame, one truth"). A flipped sign in this
 * file is the bug that renders the boom to windward, so the transforms route
 * through the unit-tested frameAdapter and the sim's signed rig pose.
 *
 *   root.position  ◀─ simPositionToThree(state.pos)     world placement
 *   yaw.rotation.y ◀─ headingToThreeYaw(state.heading)  heading
 *   heel.rotation.z◀─ heelToThreeRoll(state.heel)       heel/roll
 *   boom.rotation.y◀─ frame.rig.mainBoomRad             main, leeward
 *   jib.rotation.y ◀─ frame.rig.jibBoomRad              jib, leeward
 *   {main,jib}sail.scale.x ◀─ sailFill(frame, boomRad)  belly to leeward
 *   rudder.rotation.y ◀─ controls.rudder * maxRudderRad steering (direct map)
 *
 * Boom sign: the boat model has starboard at +X and the boom's children extend
 * aft (+Z); a +rotation.y sends the boom aft-end to +X (starboard). The sim's
 * rig.mainBoomRad is +(over starboard) too, so the mapping is identity ... boom
 * and sim agree on which side is leeward with no inversion.
 *
 * Sail belly: each sail's camber is baked to local +X (proceduralSloop), which
 * only reads as leeward while the boom is to starboard. Mirroring the sail
 * mesh's X (scale.x = ±1) throws the draft to whichever side the boom swung;
 * scale.x eases through 0 at head-to-wind or while the sim reports luffing, so
 * a tack visibly luffs flat and fills again on the new side instead of staying
 * inflated to windward.
 */
export interface BoatView {
  readonly rig: BoatRig
  /** Drive every animated node from one sim frame. */
  update(state: BoatState, frame: SimFrame, controls: Controls, maxRudderRad: number): void
}

/**
 * Boom angle (rad) past which a sail reads as fully bellied. Below it the draft
 * eases toward the centerline — the flogging look as the bow passes through the
 * eye of the wind during a tack. ~4°, comfortably inside the hard-sheeted boom
 * limits (main 6°, jib 8°), so any trimmed sail always reads full.
 */
const SAIL_FILL_RAD = 0.07

/**
 * Leeward camber factor for a sail from its signed boom angle: −1 (bellied to
 * port) .. +1 (starboard), easing linearly through 0 at head-to-wind. Applied
 * as the sail mesh's scale.x, mirroring the +X-baked draft onto the leeward side.
 */
const sailFill = (frame: SimFrame, boomRad: number): number =>
  frame.luffing ? 0 : Math.max(-1, Math.min(1, boomRad / SAIL_FILL_RAD))

export const createBoatView = (rig: BoatRig): BoatView => ({
  rig,
  update(state, frame, controls, maxRudderRad) {
    const [x, y, z] = simPositionToThree(state.pos)
    rig.root.position.set(x, y, z)
    rig.yaw.rotation.y = headingToThreeYaw(state.heading)
    rig.heel.rotation.z = heelToThreeRoll(state.heel)
    rig.boom.rotation.y = frame.rig.mainBoomRad
    rig.jib.rotation.y = frame.rig.jibBoomRad
    // Throw each sail's belly to the side the boom swung (leeward). The draft is
    // baked to local +X; mirroring scale.x flips it to port on the other tack
    // and flattens it through the eye of the wind.
    if (rig.mainsail) rig.mainsail.scale.x = sailFill(frame, frame.rig.mainBoomRad)
    if (rig.jibSail) rig.jibSail.scale.x = sailFill(frame, frame.rig.jibBoomRad)
    // Direct helm->blade map. + helm yaws the bow to starboard, so the rudder
    // trailing edge (aft, +Z) deflects to starboard (+rotation.y). Visual sign
    // gets a final confirm when controls land (MCR-170).
    rig.rudder.rotation.y = controls.rudder * maxRudderRad
  },
})
