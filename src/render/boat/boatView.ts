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
 *   rudder.rotation.y ◀─ controls.rudder * maxRudderRad steering (direct map)
 *
 * Boom sign: the boat model has starboard at +X and the boom's children extend
 * aft (+Z); a +rotation.y sends the boom aft-end to +X (starboard). The sim's
 * rig.mainBoomRad is +(over starboard) too, so the mapping is identity ... boom
 * and sim agree on which side is leeward with no inversion.
 */
export interface BoatView {
  readonly rig: BoatRig
  /** Drive every animated node from one sim frame. */
  update(state: BoatState, frame: SimFrame, controls: Controls, maxRudderRad: number): void
}

export const createBoatView = (rig: BoatRig): BoatView => ({
  rig,
  update(state, frame, controls, maxRudderRad) {
    const [x, y, z] = simPositionToThree(state.pos)
    rig.root.position.set(x, y, z)
    rig.yaw.rotation.y = headingToThreeYaw(state.heading)
    rig.heel.rotation.z = heelToThreeRoll(state.heel)
    rig.boom.rotation.y = frame.rig.mainBoomRad
    rig.jib.rotation.y = frame.rig.jibBoomRad
    // Direct helm->blade map. + helm yaws the bow to starboard, so the rudder
    // trailing edge (aft, +Z) deflects to starboard (+rotation.y). Visual sign
    // gets a final confirm when controls land (MCR-170).
    rig.rudder.rotation.y = controls.rudder * maxRudderRad
  },
})
