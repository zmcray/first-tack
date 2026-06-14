import type { Object3D } from 'three'
import { toRad } from '../../sim'
import { apparentBowAngleToLocalYaw } from '../frameAdapter'
import { RENDER_PARAMS } from '../renderParams'
import type { BoatRig } from '../boat/rigContract'
import type { WindCue } from '../windViz'

/**
 * Sim-driven sail telltales. The procedural sloop places small coral streamers
 * (named 'telltale') on the main and jib; this cue animates the ones it finds
 * from the live frame rather than adding a parallel set:
 *   - flying  ... they stream aft, yawing gently toward the apparent-wind side
 *                 (apparentBowAngleToLocalYaw, scaled down so shifts read
 *                 without the streamers swinging wildly).
 *   - luffing ... they break and lift (rotation.x kicks the tip up) the instant
 *                 frame.luffing is true ... the visual the sailor reads as "ease
 *                 or bear off."
 *
 * The streamers belong to the boat rig (created in proceduralSloop, freed by the
 * scene's dispose sweep); this cue owns no GPU resources, it only drives their
 * rotation. Reads only frame state, never recomputes wind.
 */
export const createSailTelltalesCue = (rig: BoatRig): WindCue => {
  const P = RENDER_PARAMS.windViz.telltale
  const luffLiftRad = toRad(P.luffLiftDeg)

  const telltales: Object3D[] = []
  rig.root.traverse((o) => {
    if (o.name === 'telltale') telltales.push(o)
  })

  return {
    layer: 'telltales',
    setVisible(on) {
      for (const t of telltales) t.visible = on
    },
    update(_dt, frame, _env, _boatPos) {
      const streamYaw = apparentBowAngleToLocalYaw(frame.apparent.angleRad) * P.streamFactor
      const liftX = frame.luffing ? -luffLiftRad : 0
      for (const t of telltales) {
        t.rotation.y = streamYaw
        t.rotation.x = liftX
      }
    },
    dispose() {
      // Telltale meshes are owned by the boat rig and freed by scene.ts's
      // traverse sweep; this cue only animates them. Just drop our references.
      telltales.length = 0
    },
  }
}
