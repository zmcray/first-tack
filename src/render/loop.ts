import { Vector3 } from 'three'
import type { Simulator } from '../sim'
import type { ControlsHandle } from './controls'
import { headingToThreeYaw, simPositionToThree } from './frameAdapter'
import { blendPose, createBlendedPose } from './interpolate'
import { oceanSurfaceHeight } from './ocean'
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
  /**
   * Advance and render exactly one frame of `dt` seconds, outside rAF.
   *
   * This is the same frame body the rAF loop runs, exposed so a deterministic
   * driver can step the world without wall-clock: the visual-capture harness
   * (scripts/shot.mjs) stops the loop, steps a fixed number of fixed-size
   * frames, and screenshots — so a capture is reproducible frame-for-frame
   * instead of depending on how fast the machine happened to render. Keeping
   * this as the SAME code path the live loop uses is the point: a capture can
   * never diverge from what a player sees.
   *
   * `render: false` runs the full world update but skips the draw call. Winding
   * a capture forward 20 s means 1200 frames of world update, and drawing every
   * one of them costs minutes on a software rasteriser while only the last
   * frame is ever seen. World state still advances identically — anything that
   * accumulates (wake history, particle drift, water scroll) is updated in the
   * update pass, not the draw.
   */
  step(dt: number, render?: boolean): void
}

/** Largest wall delta fed per frame; mirrors the sim's own resume clamp. */
const MAX_FRAME_DT = 0.25

export const createLoop = (
  sim: Simulator,
  handles: SceneHandles,
  controls: ControlsHandle,
): RenderLoop => {
  const { camera, cameraRig, boatView, water, wake, windViz, sky } = handles
  const boatPos = new Vector3() // reused each frame, no per-frame allocation
  const pose = createBlendedPose() // reused blended render pose (MCR-494)
  // Bound once, not per frame, but reads `water.time`/`water.params` on every
  // call so the hull always floats on the sea the GPU is currently drawing —
  // the ocean rebuilds its wave table whenever the wind changes, and a sampler
  // that captured the old table would quietly float the boat on a different sea.
  const seaHeightAt = (x: number, z: number): number =>
    oceanSurfaceHeight(x, z, water.time, water.params)
  // Dev-only: expose the same sampler the hull floats on so the geometry probe
  // (scripts/diag.mjs) measures against the exact sea the boat is using.
  if (import.meta.env.DEV) window.__ftSeaHeight = seaHeightAt
  let raf = 0
  let last = 0
  let running = false

  /**
   * One frame of world update + render. Split out of `frame` so the rAF driver
   * and the deterministic capture driver share a single body (see `step`).
   */
  const advance = (dt: number, render = true): void => {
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
    boatView.update(
      pose,
      simFrame,
      sim.controls,
      sim.params.maxRudderRad,
      sim.conditions.chop,
      seaHeightAt,
    )
    // The sea is driven by the SAME environment sample the sails are: wave
    // height, wave direction and chop all come out of this tick's conditions,
    // so the water can never be running a different wind from the boat on it.
    water.update(dt, boatPos, sim.conditions.chop, sim.conditions.environment)
    // The boat's disturbance of that water, AFTER the sea has been advanced —
    // the wake samples the surface, so a wake updated first would lay itself on
    // last frame's sea. `seaHeightAt` is the same closure the hull floats on, so
    // the bow wave's waterline and the hull's waterline are one number.
    const env = sim.conditions.environment
    wake.update(dt, {
      x: boatPos.x,
      z: boatPos.z,
      yawRad: yaw,
      surgeMs: pose.u,
      swayMs: pose.v,
      heelRad: pose.heel,
      windSpeedMs: env.windSpeedMs,
      // Wind blows TOWARD the reciprocal of where it comes from, decoded with
      // the same -Z-is-north convention the wave field uses.
      downwindX: Math.sin(env.windFromRad + Math.PI),
      downwindZ: 0 - Math.cos(env.windFromRad + Math.PI),
      seaHeightAt,
    })
    windViz.update(dt, simFrame, sim.env, boatPos)
    // Cloud drift belongs to the UPDATE pass, not the draw: a capture winds the
    // world forward with `render: false`, and a sky that only advanced when it
    // was drawn would arrive at the wrong weather.
    sky.update(dt)
    cameraRig.update(dt, boatPos, yaw)
    camera.position.copy(cameraRig.current.position)
    camera.lookAt(cameraRig.current.lookAt)
    // Through the composer, never renderer.render: the scene is HDR and
    // un-tone-mapped until the post chain's grade pass (atmosphere/postFx.ts).
    if (render) handles.draw(camera, boatPos)
  }

  const frame = (now: number): void => {
    if (!running) return
    const dt = last === 0 ? 0 : Math.min((now - last) / 1000, MAX_FRAME_DT)
    last = now
    advance(dt)
    raf = requestAnimationFrame(frame)
  }

  return {
    step: (dt: number, render = true) => advance(Math.min(dt, MAX_FRAME_DT), render),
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
