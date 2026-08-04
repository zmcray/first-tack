import type { Vector3, Scene } from 'three'
import type { Environment, SimFrame } from '../sim'
import type { BoatRig } from './boat/rigContract'
import { createNoGoWedgeCue } from './wind/noGoWedge'
import { createTrueWindArrowCue, createApparentWindArrowCue } from './wind/windArrows'
import { createSailTelltalesCue } from './wind/sailTelltales'
import { createWindParticlesCue } from './wind/windParticles'

/**
 * The wind visualization layer (MCR-169): the cues that make the invisible wind
 * legible over the 3D scene. Five independently-toggleable sub-layers ... a
 * drifting wind-field, the true-wind arrow, a separate (opt-in) apparent-wind
 * arrow, sail telltales, and the no-go wedge ... each driven ONLY by the sim's
 * authoritative SimFrame / env
 * (MCR-167's "one frame, one truth"; nothing here recomputes wind). Default is
 * minimal (Mayer's coherence principle): only the no-go wedge shows at start.
 *
 * Every sim->three directional conversion routes through the unit-tested
 * frameAdapter helpers (windFromToThreeYaw / apparentBowAngleToLocalYaw) ...
 * frame-convention sign errors are this project's named bug class, so none of
 * that math lives inline here.
 *
 * Composition: each cue self-parents (to the scene or the boat rig) at
 * construction and exposes a uniform {layer, setVisible, update, dispose}. The
 * handle fans `update` out to the on-screen cues each frame and owns the single
 * `dispose()` seam ... wired into scene.ts's dispose() so non-Mesh GPU objects
 * (a Points particle system escapes the `instanceof Mesh` traverse sweep) are
 * freed on StrictMode remount / context-restore rebuild.
 */

/** The toggleable wind cues. `arrows` is the true-wind arrow; `apparent` is the
 *  separate, opt-in apparent-wind arrow (its own learning layer). */
export type WindLayer = 'wedge' | 'arrows' | 'apparent' | 'telltales' | 'particles'

/** A single self-parenting cue. Construction adds its objects to scene/rig. */
export interface WindCue {
  readonly layer: WindLayer
  /** Show or hide this cue's objects. */
  setVisible(on: boolean): void
  /** Mirror the current sim frame onto this cue. Allocates nothing per frame. */
  update(dt: number, frame: SimFrame, env: Environment, boatPos: Vector3): void
  /** Free every geometry/material/texture this cue owns. */
  dispose(): void
}

export interface WindVizHandles {
  /** Drive every visible cue from one sim frame. No per-frame allocation. */
  update(dt: number, frame: SimFrame, env: Environment, boatPos: Vector3): void
  /** Toggle a single cue (HUD control / per-lesson policy). */
  setLayer(layer: WindLayer, on: boolean): void
  /** Current on/off state of a cue (for the HUD to reflect the default). */
  isLayerOn(layer: WindLayer): boolean
  /** Free all wind-layer GPU resources. Idempotent. */
  dispose(): void
}

/**
 * Default-minimal start state (Mayer's coherence principle): the low-clutter
 * cues are on ... the no-go wedge (highest teaching value), the sail telltales
 * (also a boat detail carried over from the scene, so this preserves the approved
 * hero look), and the true-wind arrow (not optional ... it is the reference every
 * other reading is relative to) ... while the heavier, more explicit overlays
 * (apparent wind, drifting particles) stay opt-in via the HUD.
 */
/**
 * Every cue name, so callers that must reason about the whole set (the visual
 * capture harness forcing a known layer state) enumerate it from here rather
 * than hand-listing the union and silently missing one added later.
 */
export const ALL_WIND_LAYERS: readonly WindLayer[] = [
  'wedge',
  'arrows',
  'apparent',
  'telltales',
  'particles',
]

export const DEFAULT_WIND_LAYERS: Record<WindLayer, boolean> = {
  wedge: true,
  telltales: true,
  // True wind is ALWAYS on and has no HUD toggle (see WIND_LAYERS): where the
  // wind is coming from is not an optional overlay, it is the thing every other
  // reading is relative to. A sailor who switched it off was left guessing.
  arrows: true,
  apparent: false,
  particles: false,
}

export const createWindViz = (scene: Scene, rig: BoatRig): WindVizHandles => {
  // Each cue adds itself to the scene (world-anchored) or the rig (boat-anchored)
  // at construction. Cues are filled in across MCR-169's units (wedge, arrows,
  // telltales, particles); the composer below is agnostic to which exist.
  const cues: WindCue[] = [
    createNoGoWedgeCue(scene),
    createTrueWindArrowCue(rig),
    createApparentWindArrowCue(rig),
    createSailTelltalesCue(rig),
    createWindParticlesCue(scene),
  ]

  const on: Record<WindLayer, boolean> = { ...DEFAULT_WIND_LAYERS }
  const applyVisibility = (): void => {
    for (const cue of cues) cue.setVisible(on[cue.layer])
  }
  applyVisibility()

  return {
    update(dt, frame, env, boatPos) {
      for (const cue of cues) {
        if (on[cue.layer]) cue.update(dt, frame, env, boatPos)
      }
    },
    setLayer(layer, isOn) {
      on[layer] = isOn
      applyVisibility()
    },
    isLayerOn(layer) {
      return on[layer]
    },
    dispose() {
      // Isolate each cue: one cue's dispose() throwing must not strand the
      // others' GPU resources, nor abort the scene.ts dispose sweep that runs
      // after this (windViz.dispose is the first step there). Freeing the
      // particle Points system is the whole reason this seam exists.
      for (const cue of cues) {
        try {
          cue.dispose()
        } catch (err) {
          console.error('windViz: a wind cue failed to dispose', err)
        }
      }
    },
  }
}
