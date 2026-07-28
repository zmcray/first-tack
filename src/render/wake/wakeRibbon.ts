import { BufferAttribute, BufferGeometry, DynamicDrawUsage, Sphere, Vector3 } from 'three'
import {
  WAKE_ENVELOPE_MARGIN,
  kelvinHalfWidth,
  type MutableTrackSample,
  type WakeTrail,
} from './wakeTrail'

/**
 * The world-anchored mesh the wake is painted on.
 *
 * One quad strip, `capacity` rows deep and `lateralSegments + 1` columns wide.
 * Row `i` is one recorded instant of the boat's track; the columns fan across
 * the Kelvin envelope at that instant. Topology is built once and never changes
 * — only the positions and the per-vertex wake attributes are rewritten, and
 * the draw range shrinks to whatever the trail actually holds — so a frame costs
 * one buffer upload and no allocation at all.
 *
 * Rows are written oldest-first into a LINEAR buffer even though the trail
 * behind it is a ring. That is the whole reason `WakeTrail.read` indexes from
 * the oldest sample: if the ring's wrap leaked into the geometry, one strip of
 * quads per lap would connect the newest row to the oldest and draw a triangle
 * across the entire ocean.
 *
 * Vertex positions are the wake's REST coordinates — the Gerstner surface's
 * undisplaced XZ. The material then runs the same wave sum the ocean's own
 * vertex shader does, at the same coordinates, so the ribbon lands exactly on
 * the water instead of hovering over the troughs and sinking into the crests.
 */

/** Per-vertex wake parameters, packed into one vec4 attribute. */
export const WAKE_ATTRIBUTE = 'aWake'

export interface WakeRibbonOptions {
  /** Quads across the strip; one more than this is the column count. */
  readonly lateralSegments: number
  readonly maxHalfWidthM: number
  /** The transom's half-beam: the width the disturbance leaves the hull at. */
  readonly minHalfWidthM: number
  /** Rows in the strip. Must be the trail's capacity, or the oldest samples
   *  silently fall off a shorter ribbon than the trail is keeping. */
  readonly rows: number
}

export interface WakeRibbon {
  readonly geometry: BufferGeometry
  /**
   * Rewrite the strip from the trail's current contents. Returns the number of
   * rows drawn, which a test can assert against without a GPU.
   */
  rebuild(trail: WakeTrail): number
  dispose(): void
}

/**
 * Column positions across the envelope, in [-1, 1].
 *
 * Deliberately NOT evenly spaced: the wake's whole visual signature lives on the
 * cusp lines at |side| = 1, where the divergent waves pile up, and an even fan
 * spends most of its columns on the empty middle. Pushing the samples toward the
 * edges (a cubic ease) puts the resolution where the gradient is.
 */
const columnPosition = (col: number, columns: number): number => {
  const t = (col / (columns - 1)) * 2 - 1
  const a = Math.abs(t)
  return Math.sign(t) * (a * a * a * 0.55 + a * 0.45)
}

export const createWakeRibbon = (options: WakeRibbonOptions): WakeRibbon => {
  const columns = Math.max(3, options.lateralSegments + 1)
  const rows = Math.max(2, options.rows)
  const vertexCount = rows * columns
  const positions = new Float32Array(vertexCount * 3)
  const wake = new Float32Array(vertexCount * 4)

  // Column offsets are fixed for the life of the mesh, so precompute them.
  const sides = new Float32Array(columns)
  for (let c = 0; c < columns; c++) sides[c] = columnPosition(c, columns)

  const quadCount = (rows - 1) * (columns - 1)
  const indices = new Uint32Array(quadCount * 6)
  let w = 0
  for (let r = 0; r < rows - 1; r++) {
    for (let c = 0; c < columns - 1; c++) {
      const a = r * columns + c
      const b = a + 1
      const d = a + columns
      const e = d + 1
      // Wound so the strip faces +Y with the track running from -Z to +Z; the
      // material is double-sided anyway (the camera dips below crests) but a
      // consistent winding keeps the normal usable if it ever is not.
      indices[w++] = a
      indices[w++] = d
      indices[w++] = b
      indices[w++] = b
      indices[w++] = d
      indices[w++] = e
    }
  }

  const geometry = new BufferGeometry()
  const positionAttr = new BufferAttribute(positions, 3)
  const wakeAttr = new BufferAttribute(wake, 4)
  positionAttr.setUsage(DynamicDrawUsage)
  wakeAttr.setUsage(DynamicDrawUsage)
  geometry.setAttribute('position', positionAttr)
  geometry.setAttribute(WAKE_ATTRIBUTE, wakeAttr)
  geometry.setIndex(new BufferAttribute(indices, 1))
  geometry.setDrawRange(0, 0)
  // The ribbon roams the whole world with the boat, so an auto-computed sphere
  // would be stale the instant it moved. Frustum culling is switched off on the
  // mesh instead; this is only here so three never tries to compute one.
  geometry.boundingSphere = new Sphere(new Vector3(0, 0, 0), 1e6)

  const scratch: MutableTrackSample = {
    x: 0,
    z: 0,
    fx: 0,
    fz: -1,
    speedMs: 0,
    phaseCycles: 0,
    ageS: 0,
  }

  return {
    geometry,
    rebuild(trail) {
      const used = Math.min(rows, trail.count)
      if (used < 2) {
        geometry.setDrawRange(0, 0)
        return used
      }

      // Phase is stored as an absolute running total; the ribbon wants it
      // relative to the boat, so read the newest sample's total first and
      // subtract. Newest is the last index by `read`'s oldest-first order.
      trail.read(trail.count - 1, scratch)
      const headPhase = scratch.phaseCycles

      // Rows are packed from the START of the buffer (row 0 = oldest drawn
      // sample) so the draw range is a simple prefix.
      const skip = trail.count - used
      for (let r = 0; r < used; r++) {
        trail.read(skip + r, scratch)
        // The MESH is built wider than the envelope (see WAKE_ENVELOPE_MARGIN);
        // the shader recomputes the envelope itself and knows the same margin,
        // so `side` = 1 is the rim of the strip and the cusp line sits inside it.
        const halfWidth =
          kelvinHalfWidth(
            scratch.ageS,
            scratch.speedMs,
            options.maxHalfWidthM,
            options.minHalfWidthM,
          ) * WAKE_ENVELOPE_MARGIN
        // Right-hand normal to the direction of travel, in world XZ:
        // cross(forward, +Y) with forward = (fx, 0, fz) gives (-fz, 0, fx).
        // Checked against the render frame's convention: a boat on heading 0
        // travels toward -Z, so forward = (0, -1) and right = (1, 0) = +X =
        // starboard, which is what "side +1" has to mean.
        const rx = -scratch.fz
        const rz = scratch.fx
        // Cycles of transverse phase between this row and the boat. Positive and
        // growing astern, so the arcs stand still in the boat's frame.
        const phase = headPhase - scratch.phaseCycles

        for (let c = 0; c < columns; c++) {
          const side = sides[c]
          const v = (r * columns + c) * 3
          positions[v] = scratch.x + rx * side * halfWidth
          positions[v + 1] = 0
          positions[v + 2] = scratch.z + rz * side * halfWidth

          const a = (r * columns + c) * 4
          wake[a] = side
          wake[a + 1] = scratch.ageS
          wake[a + 2] = scratch.speedMs
          wake[a + 3] = phase
        }
      }

      // Only the rows actually written are uploaded. Three has no partial-range
      // upload on a plain BufferAttribute, but bounding the DRAW range means the
      // stale tail is never rasterised, which is what matters.
      positionAttr.needsUpdate = true
      wakeAttr.needsUpdate = true
      geometry.setDrawRange(0, (used - 1) * (columns - 1) * 6)
      return used
    },
    dispose() {
      geometry.dispose()
    },
  }
}
