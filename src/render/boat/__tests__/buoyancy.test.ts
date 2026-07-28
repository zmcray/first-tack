import { describe, expect, it } from 'vitest'
import { createHullFloat, sampleHullFloat, type SeaHeightAt } from '../buoyancy'

/**
 * The frame convention is the whole risk here. A sign error in pitch or roll
 * produces a boat that leans INTO wave faces instead of over them — which reads
 * as "the physics feels wrong" rather than as an obvious bug, and is exactly the
 * frame-drift bug class this codebase names. So every axis is pinned against a
 * sea whose shape is known analytically.
 *
 * Boat-local axes: +x starboard, +y up, -z ahead. Yaw 0 means the bow points
 * along world -Z.
 */
describe('sampleHullFloat', () => {
  const out = createHullFloat()
  const at = (sea: SeaHeightAt, x = 0, z = 0, yaw = 0) =>
    sampleHullFloat(sea, x, z, yaw, out)

  it('sits level on flat water at the water height', () => {
    const r = at(() => 0)
    expect(r.heave).toBe(0)
    expect(r.pitchRad).toBe(0)
    expect(r.rollRad).toBe(0)
  })

  it('heaves to a uniformly raised sea', () => {
    expect(at(() => 2.5).heave).toBeCloseTo(2.5, 12)
  })

  it('pitches BOW UP when the water ahead is higher', () => {
    // Bow is at local -Z, so a sea that rises toward -Z lifts the bow.
    const r = at((_x, z) => -z * 0.1)
    expect(r.pitchRad).toBeGreaterThan(0)
  })

  it('pitches BOW DOWN when the water astern is higher', () => {
    const r = at((_x, z) => z * 0.1)
    expect(r.pitchRad).toBeLessThan(0)
  })

  it('rolls STARBOARD UP when the water to starboard is higher', () => {
    // Starboard is local +X.
    const r = at((x) => x * 0.1)
    expect(r.rollRad).toBeGreaterThan(0)
  })

  it('rolls PORT UP when the water to port is higher', () => {
    expect(at((x) => -x * 0.1).rollRad).toBeLessThan(0)
  })

  it('rotates the probes with the boat, so a slope pitches or rolls by heading', () => {
    // A sea sloping along world +X. Bow along -Z (yaw 0) means the slope runs
    // across the beam -> roll, no pitch. Yaw the boat a quarter turn so the bow
    // points along world -X and the SAME sea must now pitch it instead.
    const slope: SeaHeightAt = (x) => x * 0.1

    const level = sampleHullFloat(slope, 0, 0, 0, createHullFloat())
    expect(Math.abs(level.pitchRad)).toBeLessThan(1e-12)
    expect(level.rollRad).toBeGreaterThan(0)

    const turned = sampleHullFloat(slope, 0, 0, Math.PI / 2, createHullFloat())
    expect(Math.abs(turned.rollRad)).toBeLessThan(1e-12)
    expect(Math.abs(turned.pitchRad)).toBeGreaterThan(0)
  })

  it('samples around the boat, not around the origin', () => {
    // A sea that is flat everywhere except a hump far from the origin: if the
    // probes ignored the boat position, the boat would ride the hump from afar.
    const hump: SeaHeightAt = (x, z) =>
      Math.hypot(x - 500, z) < 6 ? 3 : 0
    expect(at(hump, 0, 0).heave).toBe(0)
    expect(at(hump, 500, 0).heave).toBeGreaterThan(0)
  })

  it('clamps attitude on an absurdly steep sea', () => {
    // A near-vertical wall must not throw the rig past the clamp.
    const wall: SeaHeightAt = (x, z) => -z * 100 + x * 100
    const r = at(wall)
    expect(Math.abs(r.pitchRad)).toBeLessThanOrEqual(0.3)
    expect(Math.abs(r.rollRad)).toBeLessThanOrEqual(0.26)
  })

  it('damps attitude below the raw geometric slope', () => {
    // A rigid hull bridges chop rather than lying parallel to it; the response
    // factors are what stop the boat looking magnetically stuck to the surface.
    const slopeRad = 0.2
    const sea: SeaHeightAt = (_x, z) => -z * Math.tan(slopeRad)
    const r = at(sea)
    expect(r.pitchRad).toBeGreaterThan(0)
    expect(r.pitchRad).toBeLessThan(slopeRad)
  })

  it('reuses the caller-owned scratch rather than allocating', () => {
    const scratch = createHullFloat()
    expect(sampleHullFloat(() => 1, 0, 0, 0, scratch)).toBe(scratch)
  })
})
