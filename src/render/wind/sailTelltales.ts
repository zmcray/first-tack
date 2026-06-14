import type { Object3D } from 'three'
import { toRad } from '../../sim'
import { RENDER_PARAMS } from '../renderParams'
import type { BoatRig } from '../boat/rigContract'
import type { WindCue } from '../windViz'

/**
 * Sim-driven sail telltales. The procedural sloop places small coral streamers
 * (named 'telltale') on the main and jib; this cue animates the ones it finds
 * from the live frame rather than adding a parallel set.
 *
 * The streamers are children of the boom / jib, which boatView already swings to
 * the trimmed (apparent-wind-derived) angle, so they STREAM AFT along the sail
 * for free. Adding a bow-relative yaw on top would double-count that swing (the
 * boom rotation plus the apparent angle), aiming the streamer across the sail
 * rather than along the airflow. So this cue applies only the dynamic teaching
 * signal: the telltale breaks and lifts (rotation.x kicks the tip up) the instant
 * frame.luffing is true ... the cue the sailor reads as "ease or bear off."
 *
 * The streamers belong to the boat rig (created in proceduralSloop, freed by the
 * scene's dispose sweep); this cue owns no GPU resources, it only drives their
 * rotation. Reads only frame state, never recomputes wind.
 */
export const createSailTelltalesCue = (rig: BoatRig): WindCue => {
  const luffLiftRad = toRad(RENDER_PARAMS.windViz.telltale.luffLiftDeg)

  const telltales: Object3D[] = []
  rig.root.traverse((o) => {
    if (o.name === 'telltale') telltales.push(o)
  })

  return {
    layer: 'telltales',
    setVisible(on) {
      for (const t of telltales) t.visible = on
    },
    update(_dt, frame) {
      // Flying: lie aft along the sail (rotation.x 0). Luffing: break upward.
      const liftX = frame.luffing ? -luffLiftRad : 0
      for (const t of telltales) t.rotation.x = liftX
    },
    dispose() {
      // Telltale meshes are owned by the boat rig and freed by scene.ts's
      // traverse sweep; this cue only animates them. Just drop our references.
      telltales.length = 0
    },
  }
}
