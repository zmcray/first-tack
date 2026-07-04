import { BufferGeometry, Group, Line, LineBasicMaterial, Mesh, Vector3 } from 'three'
import type { Vec2 } from '../sim'
import { makeMark } from './buoys'
import { simPositionToThree } from './frameAdapter'
import { RENDER_PARAMS } from './renderParams'

/**
 * Drill gate markers — world-anchored buoys at the gate's two sim-world endpoints,
 * plus a line across the gap, adapted to Three.js via `frameAdapter`. Mark geometry
 * comes from `buoys.ts`'s shared `makeMark`, so gates and course buoys can never
 * drift apart visually. The evaluator grades against the sim-world `Gate`; these
 * meshes are render-only and never feed back into grading.
 */

/** The render-relevant slice of a drill `Gate` (drills/schema.ts) — sim-world endpoints. */
export interface GateEndpoints {
  readonly a: Vec2
  readonly b: Vec2
}

/** A gate: a port-red mark at `a`, a starboard-green mark at `b`, an orange line across. */
export const createGateMarkers = (gate: GateEndpoints): Group => {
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
