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

/** Luffing flutter: peak belly excursion (fraction of full draft). Kept small —
 *  flogging cloth ripples near-flat; a deep pumping belly reads as cartoon. */
const FLUTTER_AMP = 0.22
/** Boom shake while its sail flogs (rad). The spar visibly rattles. */
const BOOM_SHAKE_RAD = 0.03

/**
 * Flogging waveform: two incommensurate fast ripples under a slower breathing
 * envelope. The sum never repeats on a readable period, so the cloth shakes
 * chaotically the way real flogging canvas does, instead of pumping on one
 * clean sine. `seed` decorrelates the main from the jib. Driven by sim time:
 * deterministic, and it pauses with the sim.
 */
const luffFlutter = (tSec: number, seed: number): number => {
  const envelope = 0.55 + 0.45 * Math.sin(2 * Math.PI * 0.8 * tSec + seed * 2.3)
  const ripple =
    0.62 * Math.sin(2 * Math.PI * 7.3 * tSec + seed) + 0.38 * Math.sin(2 * Math.PI * 11.9 * tSec + seed * 1.7)
  return FLUTTER_AMP * envelope * ripple
}

/**
 * Signed leeward camber factor for a sail: −1 (bellied to port) .. +1
 * (starboard), easing linearly through 0 at head-to-wind. While the sail
 * luffs, the flogging waveform above takes over around flat.
 */
const sailFill = (luffing: boolean, boomRad: number, tSec: number, seed: number): number =>
  luffing ? luffFlutter(tSec, seed) : Math.max(-1, Math.min(1, boomRad / SAIL_FILL_RAD))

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
    // A flogging sail rattles its spar: a fast shake rides the rig pose while
    // that sail luffs (per-sail flags: a blanketed jib can flog alone).
    const mainLuffs = frame.net.main.luffing
    const jibLuffs = frame.net.jib.luffing
    rig.boom.rotation.y =
      frame.rig.mainBoomRad + (mainLuffs ? BOOM_SHAKE_RAD * Math.sin(2 * Math.PI * 8.1 * state.t) : 0)
    rig.jib.rotation.y =
      frame.rig.jibBoomRad + (jibLuffs ? BOOM_SHAKE_RAD * Math.sin(2 * Math.PI * 10.3 * state.t + 0.9) : 0)
    // Throw each sail's belly to the side the boom swung (leeward), flog it
    // while that sail luffs.
    applyFill(rig.mainsail, rig.mainsailPort, sailFill(mainLuffs, frame.rig.mainBoomRad, state.t, 0))
    applyFill(rig.jibSail, rig.jibSailPort, sailFill(jibLuffs, frame.rig.jibBoomRad, state.t, 1.3))
    // Direct helm->blade map. + helm yaws the bow to starboard, so the rudder
    // trailing edge (aft, +Z) deflects to starboard (+rotation.y). Visual sign
    // gets a final confirm when controls land (MCR-170).
    rig.rudder.rotation.y = controls.rudder * maxRudderRad
  },
})
