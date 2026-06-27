import { useCallback, useEffect, useRef, useState } from 'react'
import { Vector3 } from 'three'
import { pointOfSail, type BoatState, type ConditionsMode } from '../sim'
import type { SimFrame } from '../sim/integrator'
import { createSeededSimulator } from '../render/seedSimulator'
import { createControls, shouldIgnoreKey, KEY_BINDINGS } from '../render/controls'
import { headingToThreeYaw, simPositionToThree } from '../render/frameAdapter'
import { createLoop } from '../render/loop'
import { createScene } from '../render/scene'
import { DEFAULT_WIND_LAYERS, type WindLayer, type WindVizHandles } from '../render/windViz'
import { COURSE_ID } from '../lessons/content'
import { classifierReducer, initialClassifier, type Mistake } from '../review/classifier'
import { initialThrottle, NUDGE_SHOW_S, nudgeForMistake, nudgeThrottleReducer, type CoachingNudge } from '../review/coach'
import { createReviewFeed } from '../review/feed'
import { CoachNudge } from '../review/CoachNudge'
import { Onboarding } from '../onboarding/Onboarding'
import { Hud, type HudModel } from './Hud'
import { toggleWindLayer } from './windToggles'

/** HUD refresh cadence (ms). Decoupled from the 60fps render loop ... the
 *  instruments only need to read smoothly, not every frame, and a lighter
 *  React cadence keeps re-renders off the rAF path. */
const HUD_INTERVAL_MS = 120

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
 * Input: keyboard sailing controls (rudder + sheets, MCR-170) plus camera
 * inspection (pointer drag-orbit, scroll-zoom). The boat controls flow through
 * a createControls handle into sim.setControls; the mouse stays the camera.
 */
export function SimCanvas({
  onOpenLessons,
  onOpenDrills,
}: {
  onOpenLessons: () => void
  onOpenDrills: () => void
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const [hud, setHud] = useState<HudModel | null>(null)
  // The live reflective coaching prompt (MCR-176), always-on in free-sail.
  const [nudge, setNudge] = useState<CoachingNudge | null>(null)

  // Wind-cue layer state lives in React (drives the HUD toggles) but is mirrored
  // into refs the imperative scene can read: vizRef points at the live windViz
  // (reassigned on a context-restore rebuild), layersRef holds the latest state
  // so a rebuild can restore the user's toggles instead of snapping to defaults.
  const [windLayers, setWindLayers] = useState<Record<WindLayer, boolean>>(DEFAULT_WIND_LAYERS)
  const [conditionsMode, setConditionsMode] = useState<ConditionsMode>('steady')
  const vizRef = useRef<WindVizHandles | null>(null)
  const layersRef = useRef(windLayers)
  const conditionsModeRef = useRef<ConditionsMode>(conditionsMode)
  const applyConditionsModeRef = useRef<(mode: ConditionsMode) => void>(() => {})

  // Relaunch is wired imperatively inside the effect (it reseeds the sim + the
  // scene); this ref lets the HUD button trigger it. A no-op until the effect
  // mounts, and reset on cleanup so a click after unmount can't touch a dead scene.
  const relaunchRef = useRef<() => void>(() => {})
  const onRelaunch = useCallback(() => relaunchRef.current(), [])

  const toggleLayer = useCallback((layer: WindLayer) => {
    // Compute next from the ref (kept in lockstep with state), do the imperative
    // mirror once, then set state with a plain value. The setState updater stays
    // pure ... StrictMode double-invokes updaters, which would double-fire the
    // imperative setLayer if it lived inside one.
    const next = toggleWindLayer(layersRef.current, layer)
    layersRef.current = next
    vizRef.current?.setLayer(layer, next[layer])
    setWindLayers(next)
  }, [])

  const toggleConditions = useCallback(() => {
    const next: ConditionsMode = conditionsModeRef.current === 'steady' ? 'varied' : 'steady'
    conditionsModeRef.current = next
    applyConditionsModeRef.current(next)
    setConditionsMode(next)
  }, [])

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return

    // --- Closed-loop producer (MCR-176): observe sim mistakes → review queue + a prompt ---
    // All state lives INSIDE the effect (fresh per mount, torn down on cleanup) so a
    // StrictMode double-mount never leaves a second classifier accumulating; the store's
    // per-episode-id dedup covers any overlap. `alive` gates async setState after unmount.
    let alive = true
    const reviewFeed = createReviewFeed({ courseId: COURSE_ID })
    let classifier = initialClassifier()
    let throttle = initialThrottle()
    let nudgeTimer: number | undefined

    const handleMistake = (mistake: Mistake): void => {
      reviewFeed.recordSimMistake(mistake) // queue is fed regardless of the prompt throttle
      // Throttle on WALL-CLOCK, not mistake.t: sim-time resets to the pre-roll on Relaunch,
      // which would make the cooldown compare against a stale, higher timestamp and suppress
      // every nudge for the rest of the session (MCR-255). performance.now() is monotonic
      // per page load and survives Relaunch.
      const t = nudgeThrottleReducer(throttle, performance.now() / 1000)
      throttle = t.state
      if (!t.show) return
      void nudgeForMistake(mistake)
        .then((n) => {
          if (!alive || !n) return
          setNudge(n)
          window.clearTimeout(nudgeTimer)
          nudgeTimer = window.setTimeout(() => {
            if (alive) setNudge(null)
          }, NUDGE_SHOW_S * 1000)
        })
        .catch(() => {}) // a future LLM coach (MCR-181) rejecting degrades to no prompt
    }

    const onStep = (state: BoatState, frame: SimFrame): void => {
      const r = classifierReducer(classifier, {
        t: state.t,
        pointOfSail: pointOfSail(frame.twa),
        luffing: frame.luffing,
      })
      classifier = r.state
      if (r.mistake) handleMistake(r.mistake)
    }

    // The sim survives a context-loss rebuild; only the GPU scene is recreated.
    // `let` (not const) so Relaunch can swap in a fresh seeded sim; every closure
    // below (HUD poll, poseNow, key handlers) reads the binding, so they all see
    // the new sim after a relaunch.
    let sim = createSeededSimulator(onStep, conditionsModeRef.current)
    // The ~8s beam-reach pre-roll fed onStep; discard any dwell it accumulated so the
    // first LIVE frame re-seeds lastT cleanly (no carry into the player's first seconds).
    classifier = initialClassifier()

    // Controls are created ONCE (like the sim) so the player's in-flight helm +
    // trim survive a context-restore rebuild — the recreated loop is handed this
    // same handle. The DOM key listeners below only call press/release on it.
    // `let` so Relaunch can rebind it to the fresh sim.
    let controls = createControls(sim)

    // Feed the HUD from the live sim on its own light cadence. readouts() is
    // valid immediately (the demo sim is pre-rolled), so the instruments never
    // flash empty.
    const pushHud = (): void => {
      const r = sim.readouts()
      setHud({
        speedKn: r.speedKn,
        headingDeg: r.headingDeg,
        twsKn: r.twsKn,
        twaDeg: r.twaDeg,
        rudder: sim.controls.rudder,
        // Main + jib are locked together (SHEETS_LOCKED); show one SAILS gauge
        // off the main sheet (the jib tracks it).
        sailEasePct: (1 - sim.controls.mainSheet) * 100,
        conditionsMode: sim.conditionsMode,
        chopPct: sim.conditions.chop * 100,
      })
    }
    pushHud()
    const hudTimer = window.setInterval(pushHud, HUD_INTERVAL_MS)
    applyConditionsModeRef.current = (mode: ConditionsMode) => {
      sim.setConditionsMode(mode)
      pushHud()
    }
    // Camera seed pose read from the CURRENT sim state. Used at mount AND re-read
    // on every rebuild, so a context-restore after the boat has sailed reseeds
    // the camera where the boat actually is ... not a frozen mount snapshot.
    const poseNow = (): { pos: Vector3; yaw: number } => {
      const [px, , pz] = simPositionToThree(sim.state.pos)
      return { pos: new Vector3(px, 0, pz), yaw: headingToThreeYaw(sim.state.heading) }
    }

    const seed = poseNow()
    let handles = createScene(canvas, seed.pos, seed.yaw)
    let loop = createLoop(sim, handles, controls)
    handles.resize(window.innerWidth, window.innerHeight)
    // Point the toggle handler at this scene's windViz and push the current
    // layer state onto it (a fresh windViz starts at DEFAULT_WIND_LAYERS, so this
    // restores any user toggles after a context-restore rebuild).
    const applyWindLayers = (): void => {
      vizRef.current = handles.windViz
      for (const layer of Object.keys(layersRef.current) as WindLayer[]) {
        handles.windViz.setLayer(layer, layersRef.current[layer])
      }
    }
    applyWindLayers()
    loop.start()

    const rebuild = (): void => {
      loop.stop()
      handles.dispose()
      const here = poseNow() // live pose, not the stale mount seed
      handles = createScene(canvas, here.pos, here.yaw)
      loop = createLoop(sim, handles, controls)
      handles.resize(window.innerWidth, window.innerHeight)
      applyWindLayers()
      loop.start()
    }

    // Free Sail relaunch: drop the player back to the under-sail start from any
    // state (notably stuck head-to-wind in irons, the one dead-end). Reseed the
    // sim + rebind controls, then reuse rebuild() — which recreates the scene and
    // reseeds the camera from the now-reset pose (poseNow reads the new sim), so
    // the camera lands on the boat instead of swooping in from wherever it sailed.
    const relaunch = (): void => {
      // Clean reset: drop held keys and bind a fresh handle to the new sim. A key
      // still physically down at relaunch is intentionally NOT re-applied (its
      // later keyup is a harmless no-op on the new handle) — the player re-presses
      // to resume steering.
      controls.clear()
      sim = createSeededSimulator(onStep, conditionsModeRef.current)
      classifier = initialClassifier() // reset AFTER pre-roll; throttle/session cap persists
      controls = createControls(sim)
      rebuild()
      pushHud() // refresh the instruments at once, not on the next 120ms tick
    }
    relaunchRef.current = relaunch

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
      if (e.code === 'KeyR') {
        relaunch() // Free Sail: start over / recover from irons
        return
      }
      // Stop the arrow keys (a bound steer action) from also scrolling the page.
      if (e.code in KEY_BINDINGS) e.preventDefault()
      controls.press(e.code)
    }
    const onKeyUp = (e: KeyboardEvent): void => controls.release(e.code)
    // Flush held keys whenever focus leaves the window: keyup is NOT delivered
    // when the page loses focus mid-hold (Cmd-Tab, or macOS swallowing keyup
    // under Cmd), which would otherwise strand a steer key and pin the rudder to
    // hardover — the keyboard analogue of the camera's pointercancel guard.
    const onBlur = (): void => controls.clear()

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

    return () => {
      alive = false // block any in-flight nudge resolve from setState-ing after unmount
      window.clearTimeout(nudgeTimer)
      loop.stop()
      clearInterval(hudTimer)
      controls.clear() // drop any held keys so a teardown can't leave one stuck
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
      handles.dispose()
      vizRef.current = null // the windViz is disposed; don't toggle a dead scene
      applyConditionsModeRef.current = () => {}
      relaunchRef.current = () => {} // a stray HUD click after unmount is a no-op
    }
  }, [])

  return (
    <div className="sim-root">
      <canvas ref={canvasRef} className="sim-canvas" />
      {hud && (
        <Hud
          model={hud}
          windLayers={windLayers}
          onToggleLayer={toggleLayer}
          onToggleConditions={toggleConditions}
          onRelaunch={onRelaunch}
          onOpenLessons={onOpenLessons}
          onOpenDrills={onOpenDrills}
        />
      )}
      <CoachNudge nudge={nudge} />
      <Onboarding />
    </div>
  )
}
