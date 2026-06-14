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
 * True + apparent wind arrows at the masthead. Both fly WITH the wind (the tip
 * points downwind, the way a streamer or wind barb reads); the no-go wedge
 * already shows the upwind source.
 *
 * The correctness crux is the parenting, not the math:
 *   - the TRUE arrow is a child of rig.root (ABOVE the yaw group), so it follows
 *     the boat's position but NOT its heading ... it shows a world direction,
 *     aimed by windFromToThreeYaw(env.windFromRad).
 *   - the APPARENT arrow is a child of rig.yaw (UNDER the yaw group), so it
 *     inherits heading; its own rotation adds only the bow-relative apparent
 *     angle via apparentBowAngleToLocalYaw(frame.apparent.angleRad).
 * Turning the boat therefore swings the apparent arrow but leaves the true
 * arrow's world bearing fixed. All sign math stays in the tested adapter.
 */
export const createWindArrowsCue = (rig: BoatRig): WindCue => {
  const P = RENDER_PARAMS.windViz.arrows
  const mastheadM = RENDER_PARAMS.windViz.mastheadM
  const disposables: Disposable[] = []

  const trueArrow = makeArrow(P.trueLengthM, P.trueColor, disposables)
  trueArrow.name = 'true-wind-arrow'
  trueArrow.position.set(0, mastheadM, 0)
  rig.root.add(trueArrow) // above yaw: world direction, no heading inheritance

  const apparentArrow = makeArrow(P.apparentLengthM, P.apparentColor, disposables)
  apparentArrow.name = 'apparent-wind-arrow'
  apparentArrow.position.set(0, mastheadM, -0.5)
  rig.yaw.add(apparentArrow) // under yaw: inherits heading

  return {
    layer: 'arrows',
    setVisible(on) {
      trueArrow.visible = on
      apparentArrow.visible = on
    },
    update(_dt, frame, env, _boatPos) {
      trueArrow.rotation.y = windFromToThreeYaw(env.windFromRad)
      apparentArrow.rotation.y = apparentBowAngleToLocalYaw(frame.apparent.angleRad)
      // Apparent arrow grows with apparent wind speed (a felt-wind cue).
      apparentArrow.scale.z =
        (P.apparentLengthM + P.apparentLengthPerMs * frame.apparent.speed) / P.apparentLengthM
    },
    dispose() {
      trueArrow.removeFromParent()
      apparentArrow.removeFromParent()
      for (const d of disposables) d.dispose()
    },
  }
}
