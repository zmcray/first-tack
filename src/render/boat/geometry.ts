import {
  BufferAttribute,
  BufferGeometry,
  CatmullRomCurve3,
  CylinderGeometry,
  Mesh,
  TubeGeometry,
  Vector3,
} from 'three'
import type { Material } from 'three'

/**
 * Small geometry primitives shared by every part of the boat. They live apart
 * from the parts that use them because "a thin cylinder spanning two points" is
 * needed by the hull (stanchions), the rig (shrouds) and the deck (sheet falls)
 * alike, and three has no such helper of its own.
 */

/** A point in the boat's local frame: bow -Z, starboard +X, up +Y, waterline y=0. */
export type P3 = readonly [number, number, number]

export const lerp3 = (a: P3, b: P3, t: number): P3 => [
  a[0] + (b[0] - a[0]) * t,
  a[1] + (b[1] - a[1]) * t,
  a[2] + (b[2] - a[2]) * t,
]

/**
 * A thin cylinder spanning two local points — the workhorse for wire rigging,
 * stanchions and struts. Built along +Y then rotated onto the span, because a
 * quaternion from the unit-Y axis is the one construction that never gimbals on
 * a vertical run (which is most of them).
 */
export const strut = (from: P3, to: P3, material: Material, radius = 0.012, segments = 5): Mesh => {
  const a = new Vector3(from[0], from[1], from[2])
  const b = new Vector3(to[0], to[1], to[2])
  const dir = new Vector3().subVectors(b, a)
  const len = dir.length()
  const mesh = new Mesh(new CylinderGeometry(radius, radius, len, segments), material)
  mesh.position.copy(a).addScaledVector(dir, 0.5)
  mesh.quaternion.setFromUnitVectors(new Vector3(0, 1, 0), dir.normalize())
  return mesh
}

/**
 * A rope between two points, hanging under its own weight.
 *
 * A line drawn dead straight between two fittings is one of the clearest tells
 * that a boat was modelled rather than photographed: real cordage always sags,
 * and the eye is extremely good at spotting a rope that does not. `sag` is the
 * drop at mid-span in metres — near zero for a loaded sheet under strain, a good
 * fraction of the span for a slack tail.
 *
 * Modelled as a parabola rather than a true catenary because over the spans on a
 * small boat the two are indistinguishable, and a parabola costs no cosh().
 */
export const rope = (
  from: P3,
  to: P3,
  material: Material,
  sag: number,
  radius = 0.011,
  segments = 14,
): Mesh => {
  const points: Vector3[] = []
  for (let i = 0; i <= segments; i++) {
    const t = i / segments
    points.push(
      new Vector3(
        from[0] + (to[0] - from[0]) * t,
        from[1] + (to[1] - from[1]) * t - sag * 4 * t * (1 - t),
        from[2] + (to[2] - from[2]) * t,
      ),
    )
  }
  const curve = new CatmullRomCurve3(points)
  return new Mesh(new TubeGeometry(curve, segments, radius, 6, false), material)
}

/**
 * A coil of rope hanging on a winch or cleat. Slack tails have to go somewhere,
 * and an otherwise-detailed cockpit with no rope in it looks abandoned.
 */
export const ropeCoil = (material: Material, radius = 0.1, turns = 3): Mesh => {
  const points: Vector3[] = []
  const steps = turns * 16
  for (let i = 0; i <= steps; i++) {
    const t = i / steps
    const a = t * Math.PI * 2 * turns
    const r = radius * (1 - 0.13 * t)
    points.push(new Vector3(Math.cos(a) * r, -t * radius * 0.5, Math.sin(a) * r * 0.72))
  }
  return new Mesh(new TubeGeometry(new CatmullRomCurve3(points), steps, 0.012, 5, false), material)
}

/** Build a non-indexed BufferGeometry from a flat position list, with normals. */
export const facetedGeometry = (positions: readonly number[]): BufferGeometry => {
  const geo = new BufferGeometry()
  geo.setAttribute('position', new BufferAttribute(new Float32Array(positions), 3))
  geo.computeVertexNormals()
  return geo
}
