import { useEffect, useRef } from 'react'
import { Vector3 } from 'three'
import { createDemoSimulator } from '../render/demoDrive'
import { headingToThreeYaw, simPositionToThree } from '../render/frameAdapter'
import { createLoop } from '../render/loop'
import { createScene } from '../render/scene'

/** Drag sensitivity: radians of orbit per pixel of pointer movement. */
const ORBIT_SENS = 0.005

/**
 * The single React component that owns the Three.js renderer. Everything below
 * is imperative; React's only jobs are to give us a canvas and to tell us when
 * to tear down.
 *
 * Hardened for two lifecycles:
 *  - StrictMode double-mount (dev): the effect mounts, the cleanup disposes
 *    fully, then it mounts again. Without the complete dispose path this would
 *    run two rAF loops driving one sim at double speed.
 *  - WebGL context loss (prod): on `webglcontextlost` the loop stops; on
 *    `webglcontextrestored` the scene is rebuilt through the same dispose+init
 *    path (Water.js render targets do not survive restoration in place), so a
 *    GPU reset never leaves a permanently black ocean.
 *
 * Input here is camera INSPECTION only (drag-orbit, scroll-zoom). Sailing
 * controls (rudder, sheets) are MCR-170 and deliberately absent.
 */
export function SimCanvas() {
  const canvasRef = useRef<HTMLCanvasElement>(null)

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return

    // The sim survives a context-loss rebuild; only the GPU scene is recreated.
    const sim = createDemoSimulator()
    const [ix, iy, iz] = simPositionToThree(sim.state.pos)
    const initialPos = new Vector3(ix, iy, iz)
    const initialYaw = headingToThreeYaw(sim.state.heading)

    let handles = createScene(canvas, initialPos, initialYaw)
    let loop = createLoop(sim, handles)
    handles.resize(window.innerWidth, window.innerHeight)
    loop.start()

    const rebuild = (): void => {
      loop.stop()
      handles.dispose()
      handles = createScene(canvas, initialPos, initialYaw)
      loop = createLoop(sim, handles)
      handles.resize(window.innerWidth, window.innerHeight)
      loop.start()
    }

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
    const onPointerUp = (e: PointerEvent): void => {
      if (!dragging) return
      dragging = false
      handles.cameraRig.endOrbit()
      canvas.releasePointerCapture(e.pointerId)
    }
    const onWheel = (e: WheelEvent): void => {
      e.preventDefault()
      handles.cameraRig.zoom(e.deltaY)
    }

    window.addEventListener('resize', onResize)
    canvas.addEventListener('webglcontextlost', onContextLost)
    canvas.addEventListener('webglcontextrestored', onContextRestored)
    canvas.addEventListener('pointerdown', onPointerDown)
    canvas.addEventListener('pointermove', onPointerMove)
    canvas.addEventListener('pointerup', onPointerUp)
    canvas.addEventListener('wheel', onWheel, { passive: false })

    return () => {
      loop.stop()
      window.removeEventListener('resize', onResize)
      canvas.removeEventListener('webglcontextlost', onContextLost)
      canvas.removeEventListener('webglcontextrestored', onContextRestored)
      canvas.removeEventListener('pointerdown', onPointerDown)
      canvas.removeEventListener('pointermove', onPointerMove)
      canvas.removeEventListener('pointerup', onPointerUp)
      canvas.removeEventListener('wheel', onWheel)
      handles.dispose()
    }
  }, [])

  return <canvas ref={canvasRef} className="sim-canvas" />
}
