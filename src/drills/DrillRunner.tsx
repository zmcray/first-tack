import { useCallback, useEffect, useRef, useState } from 'react'
import { Vector3 } from 'three'
import { createSimulator, pointOfSail } from '../sim'
import type { BoatState } from '../sim'
import type { SimFrame } from '../sim/integrator'
import { createControls, shouldIgnoreKey } from '../render/controls'
import { headingToThreeYaw, simPositionToThree } from '../render/frameAdapter'
import { createLoop } from '../render/loop'
import { createScene } from '../render/scene'
import { DrillDebrief } from './DrillDebrief'
import { createGateMarkers, disposeMarkers } from './markers'
import {
  drillEvalReducer,
  initialDrillEval,
  type DrillEvalState,
  type DrillSample,
} from './evaluator'
import { DRILLS_COURSE_ID } from './content'
import { drillResultsReducer, loadDrillResults, saveDrillResults } from './results'
import type { Drill, DrillResult, GapCode } from './schema'
import { COURSE_ID } from '../lessons/content'
import { classifierReducer, initialClassifier, type Mistake } from '../review/classifier'
import { initialThrottle, NUDGE_SHOW_S, nudgeForMistake, nudgeThrottleReducer, type CoachingNudge } from '../review/coach'
import { createReviewFeed } from '../review/feed'
import { CoachNudge } from '../review/CoachNudge'
import { createBrowserAudioCoach, cueForEval, type AudioCoach } from './audioCoach'
import './drills.css'

const HUD_INTERVAL_MS = 120
const ORBIT_SENS = 0.005

type Phase = 'briefing' | 'running' | 'debrief'
interface Outcome {
  readonly passed: boolean
  readonly gap?: GapCode
}

/** A short live line telling the learner how the attempt is going. */
function liveLine(drill: Drill, evalState: DrillEvalState): string {
  if (drill.criteria.kind === 'hold-band') {
    return `${evalState.holdS.toFixed(1)} / ${drill.criteria.seconds.toFixed(0)}s holding ${drill.criteria.band}`
  }
  return evalState.maneuverArmed
    ? 'Maneuver done — now sail through the gate'
    : `${drill.criteria.afterManeuver === 'tack' ? 'Tack' : 'Jibe'}, then cross the gate`
}

/**
 * Runs one drill end to end. A thin imperative shell over the existing
 * sim/render lifecycle (mirrors SimCanvas: StrictMode + context-loss hardening),
 * feeding the PURE evaluator a per-fixed-step sample via the sim's `onStep` seam.
 * On the evaluator's first terminal status it records exactly one DrillResult
 * (attempt-latched) and shows the task-gap-action debrief.
 */
export function DrillRunner({ drill, onExit }: { drill: Drill; onExit: () => void }) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const [phase, setPhase] = useState<Phase>('briefing')
  const [outcome, setOutcome] = useState<Outcome | null>(null)
  const [live, setLive] = useState<string>('')
  // Live coaching (MCR-176): OFF by default in drills (the debrief + live line is the
  // grading feedback — Mayer coherence). An opt-in toggle turns the prompt on; the ref
  // mirrors it so the imperative onStep reads the latest without re-running the effect.
  const [nudge, setNudge] = useState<CoachingNudge | null>(null)
  const [liveCoaching, setLiveCoaching] = useState(false)
  const [audioCoach, setAudioCoach] = useState(false)
  const [audioAvailable, setAudioAvailable] = useState(true)
  const liveCoachingRef = useRef(false)
  const audioCoachRef = useRef(false)
  const audioRef = useRef<AudioCoach | null>(null)
  const toggleLiveCoaching = useCallback(() => {
    const next = !liveCoachingRef.current
    liveCoachingRef.current = next
    setLiveCoaching(next)
  }, [])
  const toggleAudioCoach = useCallback(() => {
    if (audioCoachRef.current) {
      audioRef.current?.stop()
      audioRef.current = null
      audioCoachRef.current = false
      setAudioCoach(false)
      return
    }
    const coach = createBrowserAudioCoach()
    if (!coach) {
      setAudioAvailable(false)
      return
    }
    audioRef.current = coach
    audioCoachRef.current = true
    setAudioAvailable(true)
    setAudioCoach(true)
    coach.speak(`Audio coach on. ${drill.objective}`, { force: true })
  }, [drill.objective])

  // Imperative hooks the React controls drive (set inside the effect, no-ops until mounted).
  const beginRef = useRef<() => void>(() => {})

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return

    const spec = { criteria: drill.criteria, timeLimitS: drill.timeLimitS }
    let alive = true
    let sim = createSimulator({ initial: drill.scenario.initial, env: drill.scenario.env, onStep })
    let controls = createControls(sim)

    // Per-attempt grading state.
    let evalState: DrillEvalState = initialDrillEval()
    let attemptId = ''
    let recorded = false
    let grading = false
    let eventBuf: DrillSample['events'] = []
    let unsubscribe = sim.onEvent((e) => {
      eventBuf = [...eventBuf, e.type]
    })

    // Review feed (MCR-176): the queue is fed by the drill GAP on finish (regardless of the
    // live-coaching toggle). The classifier here drives ONLY the live prompt when toggled on —
    // the drill's own gap, not a sim:* card, is this surface's queue signal (no double-count).
    const reviewFeed = createReviewFeed({ courseId: COURSE_ID })
    let reviewClassifier = initialClassifier()
    let throttle = initialThrottle()
    let nudgeTimer: number | undefined
    const showCoachingNudge = (mistake: Mistake): void => {
      // Wall-clock, not mistake.t — sim-time resets on retry/relaunch and would wedge the
      // cooldown (MCR-255). performance.now() is monotonic per page load.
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
        .catch(() => {})
    }

    function onStep(state: BoatState, frame: SimFrame) {
      if (!grading) {
        eventBuf = [] // don't let events pile up during briefing/debrief
        return
      }
      const events = eventBuf
      eventBuf = []
      const sample: DrillSample = {
        t: state.t,
        twa: frame.twa,
        pointOfSail: pointOfSail(frame.twa),
        pos: state.pos,
        speed: Math.hypot(state.u, state.v),
        luffing: frame.luffing,
        events,
      }
      evalState = drillEvalReducer(spec, sample, evalState)
      // Live coaching (opt-in): ALWAYS reduce the classifier so its dwell clock stays
      // continuous (a toggle off→on must not leave a stale lastT that fabricates a full
      // dwell from the gap); gate only whether the prompt is SHOWN on the toggle.
      const rc = classifierReducer(reviewClassifier, {
        t: sample.t,
        pointOfSail: sample.pointOfSail,
        luffing: sample.luffing,
      })
      reviewClassifier = rc.state
      if (rc.mistake && liveCoachingRef.current) showCoachingNudge(rc.mistake)
      if (evalState.status !== 'running' && !recorded) {
        recorded = true
        grading = false
        finish(evalState)
      }
    }

    function finish(final: DrillEvalState) {
      if (!alive) return // a terminal step in the last frame before unmount must not persist or setState
      const result: DrillResult = {
        drillId: drill.id,
        subSkill: drill.subSkill,
        passed: final.status === 'passed',
        simElapsedS: final.elapsedS,
        gap: final.gap,
        criteriaVersion: drill.criteriaVersion,
        attemptId,
        at: Date.now(),
      }
      const next = drillResultsReducer(loadDrillResults(DRILLS_COURSE_ID), { type: 'recordResult', result })
      saveDrillResults(next)
      reviewFeed.recordDrillResult(result) // closed loop: a failed drill becomes a review-card candidate
      audioRef.current?.stop() // latest-wins: flush any queued phase cues so the verdict speaks now
      audioRef.current?.speak(
        result.passed
          ? `Passed. ${drill.passText}`
          : `Try again. ${result.gap ? drill.gapText[result.gap] ?? 'Review the drill target and retry.' : 'Review the drill target and retry.'}`,
        { force: true },
      )
      setOutcome({ passed: result.passed, gap: result.gap })
      setPhase('debrief')
    }

    const poseNow = (): { pos: Vector3; yaw: number } => {
      const [px, , pz] = simPositionToThree(sim.state.pos)
      return { pos: new Vector3(px, 0, pz), yaw: headingToThreeYaw(sim.state.heading) }
    }

    let handles = createScene(canvas, poseNow().pos, poseNow().yaw)
    let gate = drill.criteria.kind === 'cross-gate' ? createGateMarkers(drill.criteria.gate) : null
    if (gate) handles.scene.add(gate)
    let loop = createLoop(sim, handles, controls)
    handles.resize(window.innerWidth, window.innerHeight)
    loop.start()

    const rebuild = (): void => {
      loop.stop()
      if (gate) disposeMarkers(gate)
      handles.dispose()
      const here = poseNow()
      handles = createScene(canvas, here.pos, here.yaw)
      gate = drill.criteria.kind === 'cross-gate' ? createGateMarkers(drill.criteria.gate) : null
      if (gate) handles.scene.add(gate)
      loop = createLoop(sim, handles, controls)
      handles.resize(window.innerWidth, window.innerHeight)
      loop.start()
    }

    // Start / retry: reseed the sim to the scenario, reset grading, begin a fresh attempt.
    const beginAttempt = (): void => {
      controls.clear()
      unsubscribe()
      sim = createSimulator({ initial: drill.scenario.initial, env: drill.scenario.env, onStep })
      controls = createControls(sim)
      unsubscribe = sim.onEvent((e) => {
        eventBuf = [...eventBuf, e.type]
      })
      evalState = initialDrillEval()
      reviewClassifier = initialClassifier() // fresh episode state per attempt
      attemptId = globalThis.crypto?.randomUUID?.() ?? `attempt-${Date.now()}-${Math.round(Math.random() * 1e9)}`
      recorded = false
      eventBuf = []
      grading = true
      rebuild()
    }
    beginRef.current = beginAttempt

    const pushHud = (): void => {
      if (!alive) return
      const line = liveLine(drill, evalState)
      setLive(line)
      // Speak the coarse per-phase cue, NOT the ticking HUD line — every HUD tick is
      // textually distinct, which defeated exact-text dedup and flooded the speech
      // queue at ~8 utterances/s in hold-band drills (MCR-462).
      if (grading && audioCoachRef.current) audioRef.current?.speak(cueForEval(drill, evalState))
    }
    pushHud()
    const hudTimer = window.setInterval(pushHud, HUD_INTERVAL_MS)

    const onResize = (): void => handles.resize(window.innerWidth, window.innerHeight)
    const onContextLost = (e: Event): void => {
      e.preventDefault()
      loop.stop()
    }
    const onContextRestored = (): void => rebuild()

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
    const onKeyDown = (e: KeyboardEvent): void => {
      if (shouldIgnoreKey(e)) return
      controls.press(e.code)
    }
    const onKeyUp = (e: KeyboardEvent): void => controls.release(e.code)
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
      alive = false
      window.clearTimeout(nudgeTimer)
      loop.stop()
      clearInterval(hudTimer)
      controls.clear()
      unsubscribe()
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
      if (gate) disposeMarkers(gate)
      handles.dispose()
      audioRef.current?.stop()
      audioRef.current = null
      audioCoachRef.current = false
      beginRef.current = () => {}
    }
  }, [drill])

  const start = useCallback(() => {
    beginRef.current()
    setOutcome(null)
    setPhase('running')
    audioRef.current?.speak(`Start drill. ${drill.objective}`, { force: true })
  }, [drill.objective])

  return (
    <div className="drill-root">
      <canvas ref={canvasRef} className="sim-canvas" />

      <header className="drill-head">
        <button type="button" className="drill-back" onClick={onExit}>
          ← Drills
        </button>
        <span className="drill-title">{drill.title}</span>
        {phase === 'running' ? <span className="drill-live">{live}</span> : null}
        {phase === 'running' ? (
          <button
            type="button"
            className={`drill-coach-toggle${liveCoaching ? ' is-on' : ''}`}
            aria-pressed={liveCoaching}
            onClick={toggleLiveCoaching}
          >
            Live coaching: {liveCoaching ? 'on' : 'off'}
          </button>
        ) : null}
        {phase === 'running' ? (
          <button
            type="button"
            className={`drill-audio-toggle${audioCoach ? ' is-on' : ''}`}
            aria-pressed={audioCoach}
            disabled={!audioAvailable && !audioCoach}
            onClick={toggleAudioCoach}
          >
            {audioAvailable ? `Audio coach: ${audioCoach ? 'on' : 'off'}` : 'Audio unavailable'}
          </button>
        ) : null}
      </header>

      {phase === 'running' ? <CoachNudge nudge={nudge} /> : null}

      {phase === 'briefing' ? (
        <div className="drill-overlay">
          <div className="drill-card">
            <h2 className="drill-card-title">{drill.title}</h2>
            <p className="drill-card-objective">{drill.objective}</p>
            <button type="button" className="drill-start" onClick={start}>
              Start drill
            </button>
          </div>
        </div>
      ) : null}

      {phase === 'debrief' && outcome ? (
        <DrillDebrief drill={drill} outcome={outcome} onRetry={start} onExit={onExit} />
      ) : null}
    </div>
  )
}
