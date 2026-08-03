import { describe, expect, it } from 'vitest'
import { createOceanGeometry, DEFAULT_OCEAN_GEOMETRY } from '../oceanGeometry'

/**
 * Structure only — a mesh cannot be looked at in vitest. These assert the
 * properties the rest of the ocean depends on and that a screenshot would not
 * reveal: that the index buffer stays inside the vertex buffer (an overrun is a
 * GPU crash or garbage triangles, not a visual regression), that the cell
 * schedule the shader's LOD reads is the one the tessellation actually has, and
 * that the disc reaches past the fog's opaque distance so no plane edge ever
 * shows.
 */
describe('createOceanGeometry', () => {
  it('never indexes past the end of the vertex buffer', () => {
    const { geometry, vertexCount } = createOceanGeometry(DEFAULT_OCEAN_GEOMETRY)
    const index = geometry.getIndex()
    expect(index).not.toBeNull()
    const array = index!.array as ArrayLike<number>
    // Uint32 indices are required past 65535 vertices; a Uint16 buffer here
    // would silently wrap and shred the far rings.
    expect(index!.array).toBeInstanceOf(Uint32Array)
    let max = -1
    for (let i = 0; i < array.length; i++) max = Math.max(max, array[i])
    expect(max).toBe(vertexCount - 1)
    expect(array.length % 3).toBe(0)
  })

  it('lies flat in the XZ plane', () => {
    const { geometry } = createOceanGeometry(DEFAULT_OCEAN_GEOMETRY)
    const pos = geometry.getAttribute('position')
    for (let i = 0; i < pos.count; i += 977) expect(pos.getY(i)).toBe(0)
  })

  it('reports the cell schedule the shader LOD assumes', () => {
    const options = { ...DEFAULT_OCEAN_GEOMETRY, angularSegments: 256 }
    const { cellSlope, cellFloor } = createOceanGeometry(options)
    // Arc length between neighbours, per metre of radius.
    expect(cellSlope).toBeCloseTo((Math.PI * 2) / 256, 12)
    expect(cellFloor).toBeCloseTo(options.innerRadiusM * cellSlope, 12)
  })

  it('spends its vertices near the eye: cells grow with distance', () => {
    const { geometry } = createOceanGeometry(DEFAULT_OCEAN_GEOMETRY)
    const pos = geometry.getAttribute('position')
    const radiusOf = (i: number): number => Math.hypot(pos.getX(i), pos.getZ(i))
    const segments = DEFAULT_OCEAN_GEOMETRY.angularSegments
    // Vertex 1 opens ring 0; ring r starts at 1 + r*segments.
    const nearGap = radiusOf(1 + segments) - radiusOf(1)
    const farGap = radiusOf(1 + 300 * segments) - radiusOf(1 + 299 * segments)
    expect(nearGap).toBeGreaterThan(0)
    expect(farGap).toBeGreaterThan(nearGap * 50)
  })

  it('reaches far enough out that the fog goes opaque before the disc ends', () => {
    const { geometry } = createOceanGeometry(DEFAULT_OCEAN_GEOMETRY)
    const pos = geometry.getAttribute('position')
    let maxRadius = 0
    for (let i = 0; i < pos.count; i++) {
      maxRadius = Math.max(maxRadius, Math.hypot(pos.getX(i), pos.getZ(i)))
    }
    expect(maxRadius).toBeGreaterThanOrEqual(DEFAULT_OCEAN_GEOMETRY.outerRadiusM * 0.99)
  })

  it('staggers alternate rings so the lattice cannot beat into spokes', () => {
    const { geometry } = createOceanGeometry(DEFAULT_OCEAN_GEOMETRY)
    const pos = geometry.getAttribute('position')
    const segments = DEFAULT_OCEAN_GEOMETRY.angularSegments
    const angleOf = (i: number): number => Math.atan2(pos.getZ(i), pos.getX(i))
    const step = (Math.PI * 2) / segments
    // Ring 0 starts at angle 0; ring 1 is offset by half a step.
    expect(angleOf(1)).toBeCloseTo(0, 6)
    expect(angleOf(1 + segments)).toBeCloseTo(step * 0.5, 6)
    expect(angleOf(1 + 2 * segments)).toBeCloseTo(0, 6)
  })

  it('carries a bounding sphere generous enough that displacement cannot cull it', () => {
    const { geometry } = createOceanGeometry(DEFAULT_OCEAN_GEOMETRY)
    expect(geometry.boundingSphere?.radius).toBeGreaterThan(DEFAULT_OCEAN_GEOMETRY.outerRadiusM)
  })
})
