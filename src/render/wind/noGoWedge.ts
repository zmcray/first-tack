import { CircleGeometry, DoubleSide, Group, Mesh, MeshBasicMaterial, type Scene } from 'three'
import { NO_GO_HALF_ANGLE_RAD } from '../../sim'
import { windFromToThreeYaw } from '../frameAdapter'
import { RENDER_PARAMS } from '../renderParams'
import type { WindCue } from '../windViz'

const HALF_PI = Math.PI / 2

/**
 * No-go wedge: a translucent sector on the water fanning UPWIND from the boat,
 * spanning +/-NO_GO_HALF_ANGLE_RAD around the wind's FROM direction ... the arc
 * of headings the boat cannot sail. The half-angle is sourced from the sim
 * constant (never a literal 40) so the overlay can never disagree with where the
 * physics actually stalls the boat.
 *
 * Two nested nodes keep the two rotations from coupling through Euler order (the
 * same lesson as the boat's yaw/heel split):
 *   group  ... world-anchored: position tracks the boat, rotation.y tracks wind
 *     mesh ... a CircleGeometry sector laid flat on the water (rotation.x=-pi/2)
 *
 * CircleGeometry's angle is CCW from +X in its local XY plane. After the flat
 * rotation, the XY point (cos t, sin t) maps to three (cos t, 0, -sin t), so
 * t = pi/2 lands on local -Z; centering the sector at pi/2 puts its bisector on
 * -Z, which windFromToThreeYaw then aims at the wind source.
 */
export const createNoGoWedgeCue = (scene: Scene): WindCue => {
  const P = RENDER_PARAMS.windViz.wedge
  const half = NO_GO_HALF_ANGLE_RAD

  const group = new Group()
  group.name = 'no-go-wedge'
  group.position.y = P.yOffsetM

  const geo = new CircleGeometry(P.radiusM, P.segments, HALF_PI - half, 2 * half)
  const mat = new MeshBasicMaterial({
    color: P.color,
    transparent: true,
    opacity: P.opacity,
    side: DoubleSide,
    depthWrite: false, // a translucent overlay must not occlude water/boat/particles
  })
  const mesh = new Mesh(geo, mat)
  mesh.rotation.x = -HALF_PI // lay the fan flat on the water plane
  mesh.renderOrder = 1 // blend after the opaque scene
  group.add(mesh)
  scene.add(group)

  return {
    layer: 'wedge',
    setVisible(on) {
      group.visible = on
    },
    update(_dt, _frame, env, boatPos) {
      group.position.x = boatPos.x
      group.position.z = boatPos.z
      group.rotation.y = windFromToThreeYaw(env.windFromRad)
    },
    dispose() {
      geo.dispose()
      mat.dispose()
    },
  }
}
