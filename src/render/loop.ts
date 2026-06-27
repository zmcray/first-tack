import { Vector3 } from 'three'
import type { Simulator } from '../sim'
import type { ControlsHandle } from './controls'
import { headingToThreeYaw, simPositionToThree } from './frameAdapter'
import type { SceneHandles } from './scene'

/**
 * The render loop. requestAnimationFrame drives wall time into `sim.tick`, which
 * owns the ONLY fixed-step accumulator in the app (MCR-167: one owner per
 * concern ... there is deliberately no second accumulator here). Each frame then
 * mirrors the resulting sim state onto the boat, water, and camera, and renders.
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

    const [x, y, z] = simPositionToThree(sim.state.pos)
    boatPos.set(x, y, z)
    const yaw = headingToThreeYaw(sim.state.heading)

    // One frame() for every consumer this tick: boat pose, wind cues, and HUD
    // can never disagree about the same instant (MCR-167's "one frame, one truth").
    const simFrame = sim.frame()
    boatView.update(sim.state, simFrame, sim.controls, sim.params.maxRudderRad)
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
