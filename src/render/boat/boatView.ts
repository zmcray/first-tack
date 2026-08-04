import { clamp, toRad, type BoatState, type Controls, type SimFrame } from '../../sim'
import { headingToThreeYaw, heelToThreeRoll, simPositionToThree } from '../frameAdapter'
import { RENDER_PARAMS } from '../renderParams'
import type { Object3D } from 'three'
import { combineHeel, createHullFloat, sampleHullFloat, type SeaHeightAt } from './buoyancy'
import type { BoatRig } from './rigContract'
import type { SailHandle } from './sailShape'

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
  update(
    state: BoatState,
    frame: SimFrame,
    controls: Controls,
    maxRudderRad: number,
    chop?: number,
    /**
     * Height of the sea surface at a world (x, z). Supplied, the hull rides the
     * real wave field (see `buoyancy.ts`); omitted, it falls back to the older
     * synthetic chop motion. Optional rather than required because the drill and
     * lesson surfaces construct a BoatView without an ocean, and a boat that
     * throws when there is no sea is worse than one that bobs gently.
     */
    seaHeightAt?: SeaHeightAt,
  ): void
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
  const dragPressure = result.dragPressure
  const pressure = clamp(Math.max(result.attachment, dragPressure), 0, 1)
  // Separated flow is not the same as flogging cloth: a run has zero attached
  // flow and a rock-solid sail. Both the draft softening AND the flutter have
  // to fade out as drag pressure builds, or a correctly-eased downwind sail
  // shakes exactly like a luffing one and the sailor has no way to "fix" it.
  const instability = Math.max(result.luffSeverity, result.stallSeverity) * (1 - dragPressure)
  const softening = instability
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

const TRIMMED_TWIST_RAD = toRad(RENDER_PARAMS.boat.trimmedTwistDeg)
const EASED_TWIST_RAD = toRad(RENDER_PARAMS.boat.easedTwistDeg)

/**
 * Twist: how far the head's chord opens to leeward of the foot's.
 *
 * Three things open a leech, and all three are in the sim already. Easing the
 * sheet lets the boom rise and the top of the sail fall away — that is the
 * dominant term. Losing pressure does the same thing without touching the
 * sheet: an unloaded leech simply falls off, which is why a luffing sail looks
 * so much more open than a drawing one. And more apparent wind bends the mast
 * and stretches the cloth, opening the head a little further still.
 */
const sailTwist = (sheet: number, instability: number, apparentSpeed: number): number => {
  const trim = clamp(sheet, 0, 1)
  const base = EASED_TWIST_RAD + (TRIMMED_TWIST_RAD - EASED_TWIST_RAD) * trim
  const unloaded = EASED_TWIST_RAD * 0.55 * clamp(instability, 0, 1)
  const breeze = TRIMMED_TWIST_RAD * 0.3 * clamp(apparentSpeed / 12, 0, 1)
  return base + unloaded + breeze
}

/**
 * Draft position along the chord. Cloth stretches under load, so the belly
 * migrates aft as the breeze builds; sheet (and, on a real boat, halyard and
 * cunningham) tension drags it forward again. The window is the one a real sail
 * lives in — outside roughly 30-58% no trimmer would leave it.
 */
const sailDraftPos = (sheet: number, apparentSpeed: number): number =>
  clamp(0.44 + 0.11 * clamp(apparentSpeed / 11, 0, 1) - 0.09 * clamp(sheet, 0, 1), 0.3, 0.58)

/**
 * Breathing: a powered-up sail is never quite still. The belly pulses a couple
 * of percent as the boat works in the seaway, which is small enough to read as
 * life rather than as an animation.
 */
const breathe = (tSec: number, seed: number): number => 1 + 0.045 * Math.sin(2 * Math.PI * 0.27 * tSec + seed)

/** Drive one shader sail from the fill the flow model produced. */
const applyShape = (
  handle: SailHandle,
  fill: number,
  sheet: number,
  instability: number,
  apparentSpeed: number,
  tSec: number,
  seed: number,
): void => {
  handle.setShape({
    fill: fill * breathe(tSec, seed),
    twistRad: sailTwist(sheet, instability, apparentSpeed),
    draftPos: sailDraftPos(sheet, apparentSpeed),
    flutter: clamp(instability, 0, 1) * waveWindScale(apparentSpeed),
    time: tSec,
  })
}

export const createBoatView = (rig: BoatRig): BoatView => {
  const motionScratch: SeaMotion = { heave: 0, pitch: 0 }
  const floatScratch = createHullFloat()
  return {
    rig,
    update(state, frame, controls, maxRudderRad, chop = 0, seaHeightAt) {
      const [x, y, z] = simPositionToThree(state.pos)
      const yaw = headingToThreeYaw(state.heading)

      // Ride the real surface when there is one. The wave field's own heave and
      // slope replace the synthetic chop motion entirely rather than adding to
      // it — running both would double-count the sea and make the boat bob
      // against waves it is already following.
      let heave: number
      let pitch: number
      let waveRoll = 0
      if (seaHeightAt) {
        const float = sampleHullFloat(seaHeightAt, x, z, yaw, floatScratch)
        heave = float.heave
        pitch = float.pitchRad
        waveRoll = float.rollRad
      } else {
        const motion = seaMotion(state, chop, motionScratch)
        heave = motion.heave
        pitch = motion.pitch
      }

      rig.root.position.set(x, y + heave, z)
      rig.yaw.rotation.y = yaw
      rig.heel.rotation.x = pitch
      // Sail-driven heel and wave-driven list combine through combineHeel, which
      // lets the wave term yield as the rig's own heel eats the freeboard. Added
      // straight together they buried the lee deck and the sea drew across the
      // cockpit — see the derivation on RAIL_DOWN_RAD.
      rig.heel.rotation.z = combineHeel(heelToThreeRoll(state.heel), waveRoll)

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
      const mainFill = sailFill(frame.net.main, frame.rig.mainBoomRad, frame.apparent.speed, state.t, 0)
      const jibFill = sailFill(frame.net.jib, frame.rig.jibBoomRad, frame.apparent.speed, state.t, 1.3)
      if (rig.sails) {
        applyShape(rig.sails.main, mainFill, controls.mainSheet, mainInstability, frame.apparent.speed, state.t, 0)
        applyShape(rig.sails.jib, jibFill, controls.jibSheet, jibInstability, frame.apparent.speed, state.t, 1.9)
      } else {
        // A rig with baked cloth (an imported model) cannot twist; the best it
        // can do is swap camber twins and scale the belly.
        applyFill(rig.mainsail, rig.mainsailPort, mainFill)
        applyFill(rig.jibSail, rig.jibSailPort, jibFill)
      }
      rig.rudder.rotation.y = controls.rudder * maxRudderRad
    },
  }
}
