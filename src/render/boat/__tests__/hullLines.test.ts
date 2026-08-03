import { describe, expect, it } from 'vitest'
import type { BufferGeometry } from 'three'
import { Vector3 } from 'three'
import {
  loftBand,
  loftSurface,
  railBootBot,
  railBootTop,
  railKnuckle,
  railSheer,
  railWet,
  transomPanels,
} from '../hullLines'

/**
 * Winding regression for the hull skin.
 *
 * The hull materials are single-sided, so a face wound the wrong way is not a
 * shading nit — it is back-face culled and the hull renders as a hollow shell
 * the player can see the sea through (the "translucent boat" bug). These tests
 * pin the contract the renderer actually depends on: front faces point OUT of
 * the hull on both sides, and the transom faces aft.
 */

/** Area-weighted mean alignment of face normals with `expected` per face. */
const meanAlignment = (
  geometry: BufferGeometry,
  expected: (centroid: Vector3) => Vector3,
): number => {
  const index = geometry.getIndex()
  const pos = geometry.getAttribute('position')
  if (!index) throw new Error('geometry is not indexed')

  const a = new Vector3()
  const b = new Vector3()
  const c = new Vector3()
  const ab = new Vector3()
  const ac = new Vector3()
  const normal = new Vector3()
  const centroid = new Vector3()

  let dot = 0
  let weight = 0
  for (let i = 0; i < index.count; i += 3) {
    a.fromBufferAttribute(pos, index.getX(i))
    b.fromBufferAttribute(pos, index.getX(i + 1))
    c.fromBufferAttribute(pos, index.getX(i + 2))
    ab.subVectors(b, a)
    ac.subVectors(c, a)
    normal.crossVectors(ab, ac) // length = 2 * area, so this is area-weighted
    centroid.addVectors(a, b).add(c).multiplyScalar(1 / 3)
    const area = normal.length()
    if (area < 1e-12) continue // degenerate strip ends (e.g. the stem point)
    dot += normal.dot(expected(centroid).normalize())
    weight += area
  }
  return dot / weight
}

/** Outboard is +X on the starboard half, -X on the port half. */
const outboard = (centroid: Vector3): Vector3 =>
  new Vector3(Math.sign(centroid.x) || 1, 0, 0)

describe('hull skin winding', () => {
  it('loftSurface front faces point outboard on both sides', () => {
    const topsides = loftSurface([railSheer, railKnuckle, railWet, railBootTop])
    expect(meanAlignment(topsides, outboard)).toBeGreaterThan(0.5)
  })

  it('loftBand front faces point outboard on both sides', () => {
    const boot = loftBand(railBootTop, railBootBot)
    expect(meanAlignment(boot, outboard)).toBeGreaterThan(0.5)
  })

  it('transom panels face aft', () => {
    const { upper, bottom } = transomPanels()
    const aft = (): Vector3 => new Vector3(0, 0, 1)
    expect(meanAlignment(upper, aft)).toBeGreaterThan(0.5)
    expect(meanAlignment(bottom, aft)).toBeGreaterThan(0.5)
  })
})
