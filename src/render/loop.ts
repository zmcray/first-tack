import { Vector3 } from 'three'
import type { Simulator } from '../sim'
import type { ControlsHandle } from './controls'
import { headingToThreeYaw, simPositionToThree } from './frameAdapter'
import { blendPose, createBlendedPose } from './interpolate'
import type { SceneHandles } from './scene'

/**
 * The render loop. requestAnimationFrame drives wall time into `sim.tick`, which
 * owns the ONLY fixed-step accumulator in the app (MCR-167: one owner per
 * concern ... there is deliberately no second accumulator here). Each frame then
 * mirrors the resulting sim state onto the boat, water, and camera, and renders.
 * The boat pose is BLENDED between prevState and state at alpha =
 * accumulator/FIXED_DT ("Fix Your Timestep", MCR-494) so motion stays smooth
 * on displays whose refresh rate is not a multiple of the 60 Hz physics rate.
 *
 *   rAF(now) ─▶ controls.update(dt) ─▶ sim.tick(dt) ─▶ boatView.update(...)
 *                                                   └▶ water.update(dt, boatPos)
 *                                                   └▶ cameraRig.update(dt, boatPos, yaw) ─▶ render
 */
export interface RenderLoop {
  start(): void
  stop(): void
}

/** Largest wall delta fed per frame; mirrors the sim's own resume clamp. */
const MAX_FRAME_DT = 0.25

export const createLoop = (
  sim: Simulator,
  handles: SceneHandles,
  controls: ControlsHandle,
): RenderLoop => {
  const { renderer, scene, camera, cameraRig, boatView, water, windViz } = handles
  const boatPos = new Vector3() // reused each frame, no per-frame allocation
  const pose = createBlendedPose() // reused blended render pose (MCR-494)
  let raf = 0
  let last = 0
  let running = false

  const frame = (now: number): void => {
    if (!running) return
    const dt = last === 0 ? 0 : Math.min((now - last) / 1000, MAX_FRAME_DT)
    last = now

    // Fold held keys into the sim BEFORE the step, so this tick's physics
    // consumes the freshest helm + trim (input → setControls → tick).
    controls.update(dt)
    sim.tick(dt)

    // Interpolate the visual pose between the last two fixed steps: the
    // accumulator remainder is drawn, not discarded (no 120 Hz micro-stutter).
    blendPose(sim.prevState, sim.state, sim.alpha(), pose)
    const [x, y, z] = simPositionToThree(pose.pos)
    boatPos.set(x, y, z)
    const yaw = headingToThreeYaw(pose.heading)

    // One frame() for every consumer this tick: boat pose, wind cues, and HUD
    // can never disagree about the same instant (MCR-167's "one frame, one truth").
    const simFrame = sim.frame()
    boatView.update(pose, simFrame, sim.controls, sim.params.maxRudderRad, sim.conditions.chop)
    water.update(dt, boatPos, sim.conditions.chop)
    windViz.update(dt, simFrame, sim.env, boatPos)
    cameraRig.update(dt, boatPos, yaw)
    camera.position.copy(cameraRig.current.position)
    camera.lookAt(cameraRig.current.lookAt)
    renderer.render(scene, camera)

    raf = requestAnimationFrame(frame)
  }

  return {
    start() {
      if (running) return
      running = true
      last = 0
      raf = requestAnimationFrame(frame)
    },
    stop() {
      running = false
      if (raf) cancelAnimationFrame(raf)
      raf = 0
    },
  }
}
