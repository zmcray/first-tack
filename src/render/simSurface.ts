import { Vector3 } from 'three'
import type { Simulator } from '../sim'
import { installCaptureHarness } from './capture'
import { KEY_BINDINGS, shouldIgnoreKey, type ControlsHandle } from './controls'
import { headingToThreeYaw, simPositionToThree } from './frameAdapter'
import { createLoop, type RenderLoop } from './loop'
import { createScene, type SceneHandles } from './scene'

/** Default instrument/evaluation cadence for shared simulation surfaces. */
export const HUD_INTERVAL_MS = 120

/** Drag sensitivity: radians of orbit per pixel of pointer movement. */
export const ORBIT_SENS = 0.005

export interface SimSurfaceOptions {
  readonly canvas: HTMLCanvasElement
  /**
   * Late-bound sim accessor: both surfaces swap in a fresh simulator on
   * relaunch/retry, then call `rebuild()`. Every internal closure reads
   * through this, so it always sees the current sim.
   */
  readonly getSim: () => Simulator
  /** Late-bound controls accessor — rebound alongside the sim on relaunch/retry. */
  readonly getControls: () => ControlsHandle
  /**
   * Add surface-specific world objects to a freshly built scene (e.g. drill
   * gate markers). Runs on mount AND after every rebuild. Return a disposer
   * for the objects' GPU resources; it runs before each scene teardown.
   */
  readonly decorate?: (handles: SceneHandles) => (() => void) | void
  /**
   * Surface-specific key handling, tried before the sailing bindings.
   * Return true to consume the event (e.g. free-sail's KeyR relaunch);
   * `shouldIgnoreKey` (repeat/modifier combos) has already filtered it.
   */
  readonly onKeyDown?: (e: KeyboardEvent) => boolean | void
}

export interface SimSurface {
  /** The live scene handles (windViz, cameraRig, ...). Reassigned on every rebuild. */
  readonly handles: SceneHandles
  /**
   * Tear down and recreate the GPU scene (context restore, relaunch, retry),
   * reseeding the camera from the CURRENT sim pose — not a stale mount
   * snapshot. The sim itself survives; only the scene is recreated.
   */
  rebuild(): void
  dispose(): void
}

/**
 * The shared imperative shell under every sim surface (free-sail SimCanvas,
 * DrillRunner, future scenario players): owns createScene/createLoop, the
 * camera seed pose, the context-loss rebuild path, and all DOM input wiring.
 * Extracted (MCR-471) so the hardened lifecycle lives exactly once:
 *
 *  - StrictMode double-mount (dev): dispose() is complete, so a second mount
 *    never leaves two rAF loops driving one sim at double speed.
 *  - WebGL context loss (prod): on `webglcontextlost` the loop stops; on
 *    `webglcontextrestored` the scene is rebuilt through the same dispose+init
 *    path (Water.js render targets do not survive restoration in place), so a
 *    GPU reset never leaves a permanently black ocean.
 *  - pointercancel release: the browser fires pointercancel (not pointerup)
 *    when it takes over a gesture; without handling it the camera would
 *    freeze in orbit while the boat sailed away.
 *  - blur key-flush: keyup is NOT delivered when the page loses focus
 *    mid-hold (Cmd-Tab), which would otherwise pin the rudder to hardover.
 *  - KEY_BINDINGS preventDefault: bound steer keys (arrows) must not also
 *    scroll the page — this guard had already drifted out of one copy.
 */
export const createSimSurface = (opts: SimSurfaceOptions): SimSurface => {
  const { canvas, getSim, getControls } = opts

  // Camera seed pose read from the CURRENT sim state. Used at mount AND re-read
  // on every rebuild, so a context-restore after the boat has sailed reseeds
  // the camera where the boat actually is ... not a frozen mount snapshot.
  const poseNow = (): { pos: Vector3; yaw: number } => {
    const sim = getSim()
    const [px, , pz] = simPositionToThree(sim.state.pos)
    return { pos: new Vector3(px, 0, pz), yaw: headingToThreeYaw(sim.state.heading) }
  }

  let handles!: SceneHandles
  let loop!: RenderLoop
  let disposeDecoration: (() => void) | undefined

  const build = (): void => {
    const here = poseNow()
    handles = createScene(canvas, here.pos, here.yaw)
    disposeDecoration = opts.decorate?.(handles) ?? undefined
    loop = createLoop(getSim(), handles, getControls())
    handles.resize(window.innerWidth, window.innerHeight)
    loop.start()
  }

  const teardownScene = (): void => {
    loop.stop()
    disposeDecoration?.()
    disposeDecoration = undefined
    handles.dispose()
  }

  const rebuild = (): void => {
    teardownScene()
    build()
  }

  build()

  // Dev-only visual-capture seam (scripts/shot.mjs). Installed once, reading
  // `handles`/`loop` through getters so it survives a rebuild; guarded by DEV so
  // a production bundle never publishes a handle on the renderer.
  const disposeCapture = import.meta.env.DEV
    ? installCaptureHarness({
        getHandles: () => handles,
        getLoop: () => loop,
        getSim,
      })
    : undefined

  const onResize = (): void => handles.resize(window.innerWidth, window.innerHeight)
  const onContextLost = (e: Event): void => {
    e.preventDefault() // required, or the context never fires `restored`
    loop.stop()
  }
  const onContextRestored = (): void => rebuild()

  // Camera-inspection input.
  let dragging = false
  let lastX = 0
  let lastY = 0
  const onPointerDown = (e: PointerEvent): void => {
    dragging = true
    lastX = e.clientX
    lastY = e.clientY
    handles.cameraRig.beginOrbit()
    canvas.setPointerCapture(e.pointerId)
  }
  const onPointerMove = (e: PointerEvent): void => {
    if (!dragging) return
    const dx = e.clientX - lastX
    const dy = e.clientY - lastY
    lastX = e.clientX
    lastY = e.clientY
    handles.cameraRig.updateOrbit(-dx * ORBIT_SENS, -dy * ORBIT_SENS)
  }
  // Shared by pointerup AND pointercancel: the browser fires pointercancel
  // (not pointerup) when it takes over a gesture ... an OS edge-swipe, palm
  // rejection, a context menu. Without handling it, `dragging` would stay true
  // forever and the camera would freeze in orbit while the boat sailed away.
  const finishDrag = (e: PointerEvent): void => {
    if (!dragging) return
    dragging = false
    handles.cameraRig.endOrbit()
    if (canvas.hasPointerCapture(e.pointerId)) canvas.releasePointerCapture(e.pointerId)
  }
  const onWheel = (e: WheelEvent): void => {
    e.preventDefault()
    handles.cameraRig.zoom(e.deltaY)
  }

  // Sailing controls: keyboard, on window (sailing keys aren't canvas-focused).
  // press/release just toggle membership in the controls handle's key set; the
  // loop folds them into the sim each frame. Ignore key-repeat and modifier
  // combos so browser shortcuts (Cmd-R, etc.) don't also steer.
  const onKeyDown = (e: KeyboardEvent): void => {
    if (shouldIgnoreKey(e)) return
    if (opts.onKeyDown?.(e)) return
    // Stop the arrow keys (a bound steer action) from also scrolling the page.
    if (e.code in KEY_BINDINGS) e.preventDefault()
    getControls().press(e.code)
  }
  const onKeyUp = (e: KeyboardEvent): void => getControls().release(e.code)
  // Flush held keys whenever focus leaves the window: keyup is NOT delivered
  // when the page loses focus mid-hold (Cmd-Tab, or macOS swallowing keyup
  // under Cmd), which would otherwise strand a steer key and pin the rudder to
  // hardover — the keyboard analogue of the camera's pointercancel guard.
  const onBlur = (): void => getControls().clear()

  window.addEventListener('resize', onResize)
  window.addEventListener('keydown', onKeyDown)
  window.addEventListener('keyup', onKeyUp)
  window.addEventListener('blur', onBlur)
  canvas.addEventListener('webglcontextlost', onContextLost)
  canvas.addEventListener('webglcontextrestored', onContextRestored)
  canvas.addEventListener('pointerdown', onPointerDown)
  canvas.addEventListener('pointermove', onPointerMove)
  canvas.addEventListener('pointerup', finishDrag)
  canvas.addEventListener('pointercancel', finishDrag)
  canvas.addEventListener('wheel', onWheel, { passive: false })

  return {
    get handles() {
      return handles
    },
    rebuild,
    dispose() {
      disposeCapture?.()
      getControls().clear() // drop any held keys so a teardown can't leave one stuck
      window.removeEventListener('resize', onResize)
      window.removeEventListener('keydown', onKeyDown)
      window.removeEventListener('keyup', onKeyUp)
      window.removeEventListener('blur', onBlur)
      canvas.removeEventListener('webglcontextlost', onContextLost)
      canvas.removeEventListener('webglcontextrestored', onContextRestored)
      canvas.removeEventListener('pointerdown', onPointerDown)
      canvas.removeEventListener('pointermove', onPointerMove)
      canvas.removeEventListener('pointerup', finishDrag)
      canvas.removeEventListener('pointercancel', finishDrag)
      canvas.removeEventListener('wheel', onWheel)
      teardownScene()
    },
  }
}
