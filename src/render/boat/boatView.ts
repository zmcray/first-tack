import type { BoatState, Controls, SimFrame } from '../../sim'
import { headingToThreeYaw, heelToThreeRoll, simPositionToThree } from '../frameAdapter'
import type { Object3D } from 'three'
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
 *   {main,jib}sail belly  ◀─ sailFill(...)              belly to leeward / flutter
 *   rudder.rotation.y ◀─ controls.rudder * maxRudderRad steering (direct map)
 *
 * Boom sign: the boat model has starboard at +X and the boom's children extend
 * aft (+Z); a +rotation.y sends the boom aft-end to +X (starboard). The sim's
 * rig.mainBoomRad is +(over starboard) too, so the mapping is identity ... boom
 * and sim agree on which side is leeward with no inversion.
 *
 * Sail belly: each sail comes as a PAIR of meshes with the draft baked to +X
 * (starboard) and −X (port). The signed fill picks which twin is visible and
 * its |fill| drives that mesh's scale.x — always positive. (The old single-mesh
 * scale.x = −1 mirror rendered the sail inside-out: negative scale inverts
 * winding + normals, so the cloth was lit by nothing but its faint emissive
 * and the sails went black on port tack.) Fill eases through 0 at head-to-wind
 * so a tack flattens and refills on the new side; while a sail LUFFS the fill
 * oscillates around flat at a few Hz — canvas visibly flogging, not a caption.
 * A rig without port twins (e.g. a GLTF model that bakes its own two-sided
 * camber) falls back to the legacy signed-scale path.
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

/** Luffing flutter: belly oscillation amplitude (fraction of full draft) and
 *  per-sail frequencies (Hz). Deliberately incommensurate so the main and jib
 *  flog out of step, the way real flogging canvas never synchronizes. */
const FLUTTER_AMP = 0.3
const FLUTTER_MAIN_HZ = 5.1
const FLUTTER_JIB_HZ = 6.7

/**
 * Signed leeward camber factor for a sail: −1 (bellied to port) .. +1
 * (starboard), easing linearly through 0 at head-to-wind. While the sail
 * luffs, a small fast oscillation around flat — the flogging look — driven by
 * sim time so it is deterministic and pauses with the sim.
 */
const sailFill = (luffing: boolean, boomRad: number, tSec: number, hz: number, phase: number): number =>
  luffing
    ? FLUTTER_AMP * Math.sin(2 * Math.PI * hz * tSec + phase)
    : Math.max(-1, Math.min(1, boomRad / SAIL_FILL_RAD))

/** Show the twin matching the fill's sign and drive its draft with |fill|;
 *  scale.x stays >= 0 always. Without a port twin, legacy signed mirror. */
const applyFill = (starboard: Object3D | undefined, port: Object3D | undefined, fill: number): void => {
  if (!starboard) return
  if (!port) {
    starboard.scale.x = fill
    return
  }
  const active = fill >= 0 ? starboard : port
  const idle = fill >= 0 ? port : starboard
  idle.visible = false
  active.visible = true
  active.scale.x = Math.abs(fill)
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
    // Throw each sail's belly to the side the boom swung (leeward), flutter it
    // while that sail luffs (per-sail flags: a blanketed jib can flog alone).
    applyFill(
      rig.mainsail,
      rig.mainsailPort,
      sailFill(frame.net.main.luffing, frame.rig.mainBoomRad, state.t, FLUTTER_MAIN_HZ, 0),
    )
    applyFill(
      rig.jibSail,
      rig.jibSailPort,
      sailFill(frame.net.jib.luffing, frame.rig.jibBoomRad, state.t, FLUTTER_JIB_HZ, 1.3),
    )
    // Direct helm->blade map. + helm yaws the bow to starboard, so the rudder
    // trailing edge (aft, +Z) deflects to starboard (+rotation.y). Visual sign
    // gets a final confirm when controls land (MCR-170).
    rig.rudder.rotation.y = controls.rudder * maxRudderRad
  },
})
