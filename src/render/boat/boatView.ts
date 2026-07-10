import { clamp, type BoatState, type Controls, type SimFrame } from '../../sim'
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
 * Sail belly: each sail comes as a pair of meshes with the draft baked to +X
 * (starboard) and −X (port). The signed fill picks which twin is visible and
 * its |fill| drives that mesh's scale.x — always positive. (The old single-mesh
 * scale.x = −1 mirror rendered the sail inside-out: negative scale inverts
 * winding + normals, so the cloth was lit by nothing but its faint emissive
 * and the sails went black on port tack.) Attachment/separation continuously
 * controls pressure; deterministic flutter loosens the affected cloth.
 * A rig without port twins (e.g. a GLTF model that bakes its own two-sided
 * camber) falls back to the legacy signed-scale path.
 */
export interface BoatView {
  readonly rig: BoatRig
  /** Drive every animated node from one sim frame. */
  update(state: BoatState, frame: SimFrame, controls: Controls, maxRudderRad: number, chop?: number): void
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
const waveWindScale = (speed: number): number => clamp(speed / 6, 0.35, 1.25)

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
const sailFill = (
  result: SimFrame['net']['main'],
  boomRad: number,
  apparentSpeed: number,
  tSec: number,
  seed: number,
): number => {
  const side = Math.sign(boomRad) || 1
  const geometricFill = clamp(Math.abs(boomRad) / SAIL_FILL_RAD, 0, 1)
  // Attached lift pressurizes upwind sails; on a deep run the separated flow
  // still fills the cloth as a drag surface. Fade that drag-pressure back in
  // only beyond ~45° alpha so an ordinary over-trimmed reach still goes soft.
  const dragPressure = clamp((Math.abs(result.alpha) - Math.PI / 4) / (Math.PI * 0.2), 0, 1)
  const pressure = clamp(Math.max(result.attachment, dragPressure), 0, 1)
  const instability = Math.max(result.luffSeverity, result.stallSeverity)
  const softening = instability * (1 - dragPressure)
  const windScale = waveWindScale(apparentSpeed)
  // Flow state is continuous even when the UI-level `luffing` flag crosses
  // its classifier threshold. Keep cloth pressure continuous too: both a
  // leading-edge luff and a stalled leech progressively soften the draft.
  const baseline = geometricFill * (0.06 + 0.94 * pressure) * (1 - 0.75 * softening)
  const flutter = instability > 0 ? luffFlutter(tSec, seed) * instability * windScale : 0
  const magnitude = clamp(baseline + flutter, 0.015, 1)
  return side * magnitude
}

/** Gentle deterministic sea motion. It is presentation, not hidden dynamics:
 * heading/velocity still come exclusively from the 2D sim, while chop controls
 * how strongly the hull rides the rendered wave field. */
interface SeaMotion {
  heave: number
  pitch: number
}

const HEAVE_PHASE_OFFSET = Math.sin(0.45)
const PITCH_PHASE_A = Math.sin(0.72)
const PITCH_PHASE_B = Math.sin(-0.3)

const seaMotion = (state: BoatState, chop: number, out: SeaMotion): SeaMotion => {
  const c = clamp(chop, 0, 1)
  const encounterHz = 0.52 + Math.min(Math.abs(state.u) * 0.055, 0.22)
  const phase = state.t * encounterHz * Math.PI * 2
  const heaveWave = 0.72 * Math.sin(phase) + 0.28 * (Math.sin(phase * 1.63 + 0.45) - HEAVE_PHASE_OFFSET)
  const pitchWave =
    0.7 * (Math.sin(phase + 0.72) - PITCH_PHASE_A) +
    0.3 * (Math.sin(phase * 1.47 - 0.3) - PITCH_PHASE_B)
  out.heave = (0.018 + 0.14 * c) * heaveWave
  out.pitch = ((0.25 + 1.7 * c) * Math.PI / 180) * pitchWave
  return out
}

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

export const createBoatView = (rig: BoatRig): BoatView => {
  const motionScratch: SeaMotion = { heave: 0, pitch: 0 }
  return {
    rig,
    update(state, frame, controls, maxRudderRad, chop = 0) {
      const [x, y, z] = simPositionToThree(state.pos)
      const motion = seaMotion(state, chop, motionScratch)
      rig.root.position.set(x, y + motion.heave, z)
      rig.yaw.rotation.y = headingToThreeYaw(state.heading)
      rig.heel.rotation.x = motion.pitch
      rig.heel.rotation.z = heelToThreeRoll(state.heel)

      const mainInstability = Math.max(frame.net.main.luffSeverity, frame.net.main.stallSeverity)
      const jibInstability = Math.max(frame.net.jib.luffSeverity, frame.net.jib.stallSeverity)
      const windShake = waveWindScale(frame.apparent.speed)
      rig.boom.rotation.y =
        frame.rig.mainBoomRad +
        (mainInstability > 0
          ? BOOM_SHAKE_RAD * mainInstability * windShake * Math.sin(2 * Math.PI * 8.1 * state.t)
          : 0)
      rig.jib.rotation.y =
        frame.rig.jibBoomRad +
        (jibInstability > 0
          ? BOOM_SHAKE_RAD * jibInstability * windShake * Math.sin(2 * Math.PI * 10.3 * state.t + 0.9)
          : 0)
      applyFill(
        rig.mainsail,
        rig.mainsailPort,
        sailFill(frame.net.main, frame.rig.mainBoomRad, frame.apparent.speed, state.t, 0),
      )
      applyFill(
        rig.jibSail,
        rig.jibSailPort,
        sailFill(frame.net.jib, frame.rig.jibBoomRad, frame.apparent.speed, state.t, 1.3),
      )
      rig.rudder.rotation.y = controls.rudder * maxRudderRad
    },
  }
}
