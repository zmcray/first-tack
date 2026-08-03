import { describe, expect, it } from 'vitest'
import {
  combineHeel,
  createHullFloat,
  RAIL_DOWN_RAD,
  sampleHullFloat,
  type SeaHeightAt,
} from '../buoyancy'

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

describe('combineHeel', () => {
  it('never draws the lee rail under', () => {
    // The frame this guards against: deck awash, sea drawn across the cockpit.
    for (const sim of [-0.7, -0.5, -0.3, 0, 0.3, 0.5, 0.7]) {
      for (const wave of [-0.4, -0.2, 0, 0.2, 0.4]) {
        expect(Math.abs(combineHeel(sim, wave))).toBeLessThan(RAIL_DOWN_RAD)
      }
    }
  })

  it('gives the wave list full authority near upright', () => {
    expect(combineHeel(0, 0.1)).toBeCloseTo(0.1, 6)
  })

  it('lets the wave list yield as the rig eats the freeboard', () => {
    // Same wave, more of the boat's own heel already spent -> less list added.
    // Both sampled below the render cap, so this measures the yield itself
    // rather than the clamp on top of it.
    const nearUpright = combineHeel(0.05, 0.15) - 0.05
    const pressed = combineHeel(RAIL_DOWN_RAD * 0.6, 0.15) - RAIL_DOWN_RAD * 0.6
    expect(pressed).toBeLessThan(nearUpright)
    expect(pressed).toBeGreaterThan(0)
  })

  it('pulls heel back below the cap even when the sim alone exceeds it', () => {
    // The sim's own heelMaxRad (35 deg) sits PAST this hull's rail-down angle,
    // so the render clamp legitimately draws LESS heel than the physics asked
    // for. That is the whole point: the alternative is a deck underwater.
    const asked = RAIL_DOWN_RAD * 0.98
    expect(combineHeel(asked, 0.15)).toBeLessThan(asked)
  })

  it('still heels the right way', () => {
    expect(combineHeel(0.2, 0)).toBeGreaterThan(0)
    expect(combineHeel(-0.2, 0)).toBeLessThan(0)
  })

  it('derives rail-down from the hull rather than a magic number', () => {
    // atan(freeboard / half-beam) at the max-beam station.
    expect(RAIL_DOWN_RAD).toBeCloseTo(Math.atan2(0.699, 1.21), 12)
    expect(RAIL_DOWN_RAD).toBeGreaterThan(0.5) // ~30 deg
    expect(RAIL_DOWN_RAD).toBeLessThan(0.55)
  })
})
