import type { BufferAttribute } from 'three'
import { describe, expect, it } from 'vitest'
import { WAKE_ENVELOPE_MARGIN, KELVIN_SPREAD, createWakeTrail } from '../wakeTrail'
import { WAKE_ATTRIBUTE, createWakeRibbon } from '../wakeRibbon'

/**
 * The strip is rebuilt from scratch every frame from a ring buffer, which is
 * exactly the shape of code where an off-by-one produces a triangle stretching
 * across the ocean rather than a subtly wrong picture. These assertions are the
 * cheap version of noticing that in a screenshot.
 */

const OPTIONS = {
  lateralSegments: 6,
  maxHalfWidthM: 22,
  minHalfWidthM: 1.35,
  rows: 8,
}

const build = () => {
  const trail = createWakeTrail({ trailSeconds: 2, sampleIntervalS: 0.25 })
  const ribbon = createWakeRibbon(OPTIONS)
  return { trail, ribbon }
}

const positions = (ribbon: ReturnType<typeof createWakeRibbon>): Float32Array =>
  (ribbon.geometry.getAttribute('position') as BufferAttribute).array as Float32Array

const wakeAttr = (ribbon: ReturnType<typeof createWakeRibbon>): Float32Array =>
  (ribbon.geometry.getAttribute(WAKE_ATTRIBUTE) as BufferAttribute).array as Float32Array

describe('createWakeRibbon', () => {
  it('draws nothing until there are two rows to span', () => {
    const { trail, ribbon } = build()
    expect(ribbon.rebuild(trail)).toBe(0)
    expect(ribbon.geometry.drawRange.count).toBe(0)

    trail.advance(0, 0, 0, 0, -1, 3)
    expect(ribbon.rebuild(trail)).toBe(1)
    expect(ribbon.geometry.drawRange.count).toBe(0)

    trail.advance(0.25, 0, -1, 0, -1, 3)
    expect(ribbon.rebuild(trail)).toBe(2)
    expect(ribbon.geometry.drawRange.count).toBe(1 * 6 * 6)
  })

  it('bounds the draw range to the rows it actually wrote', () => {
    const { trail, ribbon } = build()
    for (let i = 0; i < 5; i++) trail.advance(0.25, 0, -i, 0, -1, 3)
    const rows = ribbon.rebuild(trail)
    expect(rows).toBe(5)
    // (rows - 1) bands, 6 quads each, 6 indices per quad. Anything larger would
    // rasterise the stale tail of the buffer as geometry.
    expect(ribbon.geometry.drawRange.count).toBe((rows - 1) * 6 * 6)
  })

  it('never draws more rows than the strip has, however long the trail gets', () => {
    const trail = createWakeTrail({ trailSeconds: 20, sampleIntervalS: 0.25 })
    const ribbon = createWakeRibbon(OPTIONS)
    for (let i = 0; i < 200; i++) trail.advance(0.25, i, 0, 1, 0, 3)
    expect(trail.count).toBeGreaterThan(OPTIONS.rows)
    expect(ribbon.rebuild(trail)).toBe(OPTIONS.rows)
  })

  it('fans each row perpendicular to the direction of travel at THAT instant', () => {
    const { trail, ribbon } = build()
    // Heading 0 in the render frame: travelling toward -Z, so the cross-section
    // must run along X and starboard (side +1) must be +X.
    trail.advance(0, 0, 0, 0, -1, 3)
    trail.advance(0.25, 0, -1, 0, -1, 3)
    ribbon.rebuild(trail)

    const p = positions(ribbon)
    const a = wakeAttr(ribbon)
    const columns = OPTIONS.lateralSegments + 1
    for (let c = 0; c < columns; c++) {
      const side = a[c * 4]
      // Row 0 is the oldest sample, laid down at the origin.
      expect(p[c * 3 + 2]).toBeCloseTo(0, 6)
      expect(Math.sign(p[c * 3]) || 0).toBe(Math.sign(side) || 0)
    }
  })

  it('builds the strip WAKE_ENVELOPE_MARGIN wider than the Kelvin envelope', () => {
    // The brightest thing on a wake sits exactly on the cusp line, so the mesh
    // has to extend past it — otherwise the arm is clipped by the mesh's own rim
    // and paints a dead-straight white line, the one shape water never makes.
    const { trail, ribbon } = build()
    trail.advance(0, 0, 0, 0, -1, 4)
    for (let i = 1; i < 5; i++) trail.advance(0.25, 0, -i, 0, -1, 4)
    ribbon.rebuild(trail)

    const p = positions(ribbon)
    const a = wakeAttr(ribbon)
    const columns = OPTIONS.lateralSegments + 1
    // Oldest row: age = 4 intervals = 1 s at 4 m/s.
    const ageS = a[1]
    const expected = Math.max(OPTIONS.minHalfWidthM, 4 * ageS * KELVIN_SPREAD) * WAKE_ENVELOPE_MARGIN
    expect(Math.abs(p[(columns - 1) * 3])).toBeCloseTo(expected, 5)
  })

  it('leaves already-laid rows where they were when the boat turns', () => {
    // A wake that rotates with the hull is the single most obvious tell there
    // is. Sail west along -Z, turn hard to +X, and the first rows must not move.
    const { trail, ribbon } = build()
    trail.advance(0, 0, 0, 0, -1, 3)
    trail.advance(0.25, 0, -1, 0, -1, 3)
    ribbon.rebuild(trail)
    const before = positions(ribbon).slice(0, (OPTIONS.lateralSegments + 1) * 3)

    for (let i = 1; i <= 3; i++) trail.advance(0.25, i, -1, 1, 0, 3)
    ribbon.rebuild(trail)
    const after = positions(ribbon).slice(0, (OPTIONS.lateralSegments + 1) * 3)

    // The row's own age has grown, so its Kelvin half-width has too — but it
    // must still be centred where it was and still fan along the OLD heading.
    for (let c = 0; c <= OPTIONS.lateralSegments; c++) {
      expect(after[c * 3 + 2]).toBeCloseTo(before[c * 3 + 2], 6)
      expect(Math.sign(after[c * 3]) || 0).toBe(Math.sign(before[c * 3]) || 0)
    }
  })

  it('writes the newest sample last, so the strip ends at the transom', () => {
    const { trail, ribbon } = build()
    trail.advance(0, 0, 0, 0, -1, 3)
    for (let i = 1; i < 4; i++) trail.advance(0.25, 0, -i * 0.75, 0, -1, 3)
    const rows = ribbon.rebuild(trail)

    const a = wakeAttr(ribbon)
    const columns = OPTIONS.lateralSegments + 1
    const firstAge = a[1]
    const lastAge = a[((rows - 1) * columns) * 4 + 1]
    expect(lastAge).toBeLessThan(firstAge)
  })

  it('references the transverse phase to the boat, so the arcs stand still astern', () => {
    const { trail, ribbon } = build()
    trail.advance(0, 0, 0, 0, -1, 3)
    for (let i = 1; i < 4; i++) trail.advance(0.25, 0, -i * 0.75, 0, -1, 3)
    const rows = ribbon.rebuild(trail)

    const a = wakeAttr(ribbon)
    const columns = OPTIONS.lateralSegments + 1
    // Newest row is phase zero; every row astern of it is a positive number of
    // cycles behind. Absolute phase would slide the arcs whenever speed changed.
    expect(a[((rows - 1) * columns) * 4 + 3]).toBeCloseTo(0, 9)
    expect(a[3]).toBeGreaterThan(0)
  })

  it('rebuilds without allocating a new buffer', () => {
    const { trail, ribbon } = build()
    trail.advance(0, 0, 0, 0, -1, 3)
    const buffer = positions(ribbon)
    for (let i = 1; i < 6; i++) {
      trail.advance(0.25, 0, -i, 0, -1, 3)
      ribbon.rebuild(trail)
    }
    expect(positions(ribbon)).toBe(buffer)
  })
})
