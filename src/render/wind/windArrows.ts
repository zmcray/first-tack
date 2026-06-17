import { ConeGeometry, CylinderGeometry, Group, Mesh, MeshBasicMaterial } from 'three'
import { apparentBowAngleToLocalYaw, windFromToThreeYaw } from '../frameAdapter'
import { RENDER_PARAMS } from '../renderParams'
import type { BoatRig } from '../boat/rigContract'
import type { WindCue } from '../windViz'

const HALF_PI = Math.PI / 2

interface Disposable {
  dispose(): void
}

/**
 * An unlit arrow (shaft + cone head) whose tip points along LOCAL +Z, so a
 * rotation.y from the frame-adapter helpers aims it in the wind's flow
 * direction. MeshBasic so it reads as a flat wind cue, not a lit object.
 * Geometry along +Y is rotated onto +Z (rotation.x = +pi/2).
 */
const makeArrow = (length: number, color: number, sink: Disposable[]): Group => {
  const P = RENDER_PARAMS.windViz.arrows
  const mat = new MeshBasicMaterial({ color })
  const shaftGeo = new CylinderGeometry(P.shaftRadiusM, P.shaftRadiusM, length, 8)
  const headGeo = new ConeGeometry(P.shaftRadiusM * 3, P.headM, 12)

  const shaft = new Mesh(shaftGeo, mat)
  shaft.rotation.x = HALF_PI
  shaft.position.z = length / 2

  const head = new Mesh(headGeo, mat)
  head.rotation.x = HALF_PI
  head.position.z = length + P.headM / 2

  const arrow = new Group()
  arrow.add(shaft, head)
  sink.push(shaftGeo, headGeo, mat)
  return arrow
}

/**
 * The TRUE wind arrow at the masthead (layer 'arrows'). It flies WITH the wind
 * (the tip points downwind, the way a streamer or wind barb reads); the no-go
 * wedge already shows the upwind source.
 *
 * The correctness crux is the parenting, not the math: this arrow is a child of
 * rig.root (ABOVE the yaw group), so it follows the boat's position but NOT its
 * heading — it shows a fixed WORLD direction, aimed by
 * windFromToThreeYaw(env.windFromRad). Turning the boat leaves its world bearing
 * untouched. All sign math stays in the tested adapter.
 *
 * True wind is the default-on wind arrow; apparent wind is a separate, opt-in
 * cue (see {@link createApparentWindArrowCue}) introduced as its own learning
 * layer, so a beginner first reads the steady true breeze without the felt-wind
 * arrow swinging around as they steer.
 */
export const createTrueWindArrowCue = (rig: BoatRig): WindCue => {
  const P = RENDER_PARAMS.windViz.arrows
  const mastheadM = RENDER_PARAMS.windViz.mastheadM
  const disposables: Disposable[] = []

  const trueArrow = makeArrow(P.trueLengthM, P.trueColor, disposables)
  trueArrow.name = 'true-wind-arrow'
  trueArrow.position.set(0, mastheadM, 0)
  rig.root.add(trueArrow) // above yaw: world direction, no heading inheritance

  return {
    layer: 'arrows',
    setVisible(on) {
      trueArrow.visible = on
    },
    update(_dt, _frame, env) {
      trueArrow.rotation.y = windFromToThreeYaw(env.windFromRad)
    },
    dispose() {
      trueArrow.removeFromParent()
      for (const d of disposables) d.dispose()
    },
  }
}

/**
 * The APPARENT wind arrow at the masthead (layer 'apparent') — the felt wind, a
 * later learning layer the player toggles on once true wind makes sense. It is a
 * child of rig.yaw (UNDER the yaw group), so it inherits the boat's heading; its
 * own rotation adds only the bow-relative apparent angle via
 * apparentBowAngleToLocalYaw(frame.apparent.angleRad), and it grows with apparent
 * wind speed. Turning the boat swings it (unlike the true arrow), which is the
 * whole point of teaching apparent vs. true. All sign math stays in the adapter.
 */
export const createApparentWindArrowCue = (rig: BoatRig): WindCue => {
  const P = RENDER_PARAMS.windViz.arrows
  const mastheadM = RENDER_PARAMS.windViz.mastheadM
  const disposables: Disposable[] = []

  const apparentArrow = makeArrow(P.apparentLengthM, P.apparentColor, disposables)
  apparentArrow.name = 'apparent-wind-arrow'
  apparentArrow.position.set(0, mastheadM, -0.5)
  rig.yaw.add(apparentArrow) // under yaw: inherits heading

  return {
    layer: 'apparent',
    setVisible(on) {
      apparentArrow.visible = on
    },
    update(_dt, frame) {
      apparentArrow.rotation.y = apparentBowAngleToLocalYaw(frame.apparent.angleRad)
      // Apparent arrow grows with apparent wind speed (a felt-wind cue).
      apparentArrow.scale.z =
        (P.apparentLengthM + P.apparentLengthPerMs * frame.apparent.speed) / P.apparentLengthM
    },
    dispose() {
      apparentArrow.removeFromParent()
      for (const d of disposables) d.dispose()
    },
  }
}
