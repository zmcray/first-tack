import {
  BufferGeometry,
  ConeGeometry,
  CylinderGeometry,
  Group,
  Line,
  LineBasicMaterial,
  Mesh,
  MeshStandardMaterial,
  Vector3,
} from 'three'
import { simPositionToThree } from '../render/frameAdapter'
import { RENDER_PARAMS } from '../render/renderParams'
import type { Gate } from './schema'

/**
 * Drill gate markers — world-anchored buoys at the gate's two sim-world endpoints,
 * plus a line across the gap, adapted to Three.js via `frameAdapter`. Mirrors the
 * float+topmark vocabulary of `render/buoys.ts`. The evaluator grades against the
 * sim-world `Gate`; these meshes are render-only and never feed back into grading.
 */

const FLOAT_RADIUS = 0.5
const FLOAT_HEIGHT = 1.3
const TOPMARK_HEIGHT = 1.0
const TOPMARK_RADIUS = 0.45

const makeMark = (color: number): Group => {
  const mark = new Group()
  const material = new MeshStandardMaterial({ color, roughness: 0.55, metalness: 0.1 })
  const float = new Mesh(new CylinderGeometry(FLOAT_RADIUS, FLOAT_RADIUS, FLOAT_HEIGHT, 16), material)
  float.position.y = FLOAT_HEIGHT / 2 - FLOAT_HEIGHT * 0.35
  const topmark = new Mesh(new ConeGeometry(TOPMARK_RADIUS, TOPMARK_HEIGHT, 16), material)
  topmark.position.y = float.position.y + FLOAT_HEIGHT / 2 + TOPMARK_HEIGHT / 2
  mark.add(float, topmark)
  return mark
}

/** A gate: a port-red mark at `a`, a starboard-green mark at `b`, an orange line across. */
export const createGateMarkers = (gate: Gate): Group => {
  const group = new Group()
  group.name = 'drill-gate'

  const [ax, , az] = simPositionToThree(gate.a)
  const [bx, , bz] = simPositionToThree(gate.b)

  const markA = makeMark(RENDER_PARAMS.palette.portRed)
  markA.position.set(ax, 0, az)
  const markB = makeMark(RENDER_PARAMS.palette.starboardGreen)
  markB.position.set(bx, 0, bz)

  const line = new Line(
    new BufferGeometry().setFromPoints([new Vector3(ax, 0.25, az), new Vector3(bx, 0.25, bz)]),
    new LineBasicMaterial({ color: RENDER_PARAMS.palette.buoyOrange }),
  )

  group.add(markA, markB, line)
  return group
}

/** Free a marker group's geometries/materials (called on scene teardown). */
export const disposeMarkers = (group: Group): void => {
  group.traverse((obj) => {
    if (obj instanceof Mesh || obj instanceof Line) {
      obj.geometry.dispose()
      const material = obj.material
      for (const m of Array.isArray(material) ? material : [material]) m.dispose()
    }
  })
}
