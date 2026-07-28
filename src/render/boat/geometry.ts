import { BufferAttribute, BufferGeometry, CylinderGeometry, Mesh, Vector3 } from 'three'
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

/** Build a non-indexed BufferGeometry from a flat position list, with normals. */
export const facetedGeometry = (positions: readonly number[]): BufferGeometry => {
  const geo = new BufferGeometry()
  geo.setAttribute('position', new BufferAttribute(new Float32Array(positions), 3))
  geo.computeVertexNormals()
  return geo
}
