import { useCallback, useEffect, useRef, useState } from 'react'
import { pointOfSail, type BoatState, type ConditionsMode } from '../sim'
import type { SimFrame } from '../sim/integrator'
import { createSeededSimulator } from '../render/seedSimulator'
import { createControls } from '../render/controls'
import { createSimSurface, HUD_INTERVAL_MS } from '../render/simSurface'
import { DEFAULT_WIND_LAYERS, type WindLayer, type WindVizHandles } from '../render/windViz'
import { COURSE_ID, COURSE_VERSION } from '../lessons/courseMeta'
import { loadProgress } from '../lessons/progress'
import { classifierReducer, initialClassifier, type Mistake } from '../review/classifier'
import { createNudgePresenter, type CoachingNudge } from '../review/coach'
import { createReviewFeed } from '../review/feed'
import { CoachNudge } from '../review/CoachNudge'
import { Onboarding } from '../onboarding/Onboarding'
import { deriveControlUnlocks, isControlActionUnlocked } from './controlUnlocks'
import { Hud, type HudModel } from './Hud'
import { createPolarOverlayModel } from './polarOverlay'
import { applyWindLayers, toggleWindLayer } from './windToggles'

/**
 * The React component that owns the free-sail Three.js surface. The hardened
 * imperative lifecycle (StrictMode double-mount, WebGL context-loss rebuild,
 * pointer/wheel/key wiring) lives in `render/simSurface.ts`, shared with
 * DrillRunner; this component composes it with the free-sail extras: seeded
 * sim + Relaunch, wind-cue layers, HUD, and the coaching-nudge presenter.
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
  const [controlUnlocks] = useState(() => deriveControlUnlocks(loadProgress(COURSE_ID, COURSE_VERSION)))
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
    const reviewFeed = createReviewFeed({ courseId: COURSE_ID })
    let classifier = initialClassifier()
    // The presenter owns the throttle, async resolve, auto-hide timer, and alive gate
    // (review/coach.ts). Created per mount, so the session cap resets with the effect
    // but survives Relaunch — exactly the old inline behavior.
    const nudgePresenter = createNudgePresenter({
      show: setNudge,
      hide: () => setNudge(null),
    })

    const handleMistake = (mistake: Mistake): void => {
      reviewFeed.recordSimMistake(mistake) // queue is fed regardless of the prompt throttle
      nudgePresenter.offer(mistake)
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
    const isActionUnlocked = (action: Parameters<typeof isControlActionUnlocked>[0]): boolean =>
      isControlActionUnlocked(action, controlUnlocks)
    let controls = createControls(sim, { isActionUnlocked })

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
        polar: createPolarOverlayModel({
          speedKn: r.speedKn,
          twaDeg: r.twaDeg,
          twsKn: r.twsKn,
        }),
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

    // The shared shell (render/simSurface.ts) owns createScene/createLoop, the
    // camera seed pose, the context-loss rebuild, and all pointer/wheel/key/blur
    // wiring. Free-sail contributes its extras through the seams below.
    const surface = createSimSurface({
      canvas,
      getSim: () => sim,
      getControls: () => controls,
      // Point the toggle handler at each fresh scene's windViz and push the
      // current layer state onto it (a fresh windViz starts at
      // DEFAULT_WIND_LAYERS, so this restores any user toggles after a
      // context-restore rebuild).
      decorate: (handles) => {
        vizRef.current = handles.windViz
        applyWindLayers(handles.windViz, layersRef.current)
      },
      onKeyDown: (e) => {
        if (e.code === 'KeyR') {
          relaunch() // Free Sail: start over / recover from irons
          return true
        }
      },
    })

    // Free Sail relaunch: drop the player back to the under-sail start from any
    // state (notably stuck head-to-wind in irons, the one dead-end). Reseed the
    // sim + rebind controls, then rebuild the surface — which recreates the scene
    // and reseeds the camera from the now-reset pose (the shell's poseNow reads
    // the new sim via getSim), so the camera lands on the boat instead of
    // swooping in from wherever it sailed.
    const relaunch = (): void => {
      // Clean reset: drop held keys and bind a fresh handle to the new sim. A key
      // still physically down at relaunch is intentionally NOT re-applied (its
      // later keyup is a harmless no-op on the new handle) — the player re-presses
      // to resume steering.
      controls.clear()
      sim = createSeededSimulator(onStep, conditionsModeRef.current)
      classifier = initialClassifier() // reset AFTER pre-roll; throttle/session cap persists
      controls = createControls(sim, { isActionUnlocked })
      surface.rebuild()
      pushHud() // refresh the instruments at once, not on the next 120ms tick
    }
    relaunchRef.current = relaunch

    return () => {
      nudgePresenter.dispose() // block any in-flight nudge resolve from setState-ing after unmount
      clearInterval(hudTimer)
      surface.dispose()
      vizRef.current = null // the windViz is disposed; don't toggle a dead scene
      applyConditionsModeRef.current = () => {}
      relaunchRef.current = () => {} // a stray HUD click after unmount is a no-op
    }
  }, [controlUnlocks])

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
          controlUnlocks={controlUnlocks}
        />
      )}
      <CoachNudge nudge={nudge} />
      <Onboarding />
    </div>
  )
}
