import { describe, expect, it } from 'vitest'
import {
  KELVIN_HALF_ANGLE_RAD,
  KELVIN_SPREAD,
  createTrackSample,
  createWakeTrail,
  kelvinHalfWidth,
  transverseWavelength,
} from '../wakeTrail'

/**
 * The wake's geometry is the one part of this layer a picture cannot grade. A
 * screenshot shows whether a wake looks plausible; only arithmetic shows whether
 * the wedge is the RIGHT angle, whether the arcs are at the right spacing for the
 * speed, and — the property that matters most — whether the track is genuinely
 * left behind in the world when the boat turns.
 */

const trailOf = (): ReturnType<typeof createWakeTrail> =>
  createWakeTrail({ trailSeconds: 4, sampleIntervalS: 0.25 })

describe('Kelvin geometry', () => {
  it('uses the physical 19.47deg half-angle, not a tuned one', () => {
    // arcsin(1/3). A constant of deep-water gravity waves: same for a duck and
    // for a supertanker. If this ever becomes an art dial the wake is drawing a
    // pattern that cannot exist.
    expect(KELVIN_HALF_ANGLE_RAD).toBeCloseTo(0.3398369, 6)
    expect((KELVIN_HALF_ANGLE_RAD * 180) / Math.PI).toBeCloseTo(19.4712, 3)
    expect(KELVIN_SPREAD).toBeCloseTo(Math.SQRT1_2 / 2, 6)
  })

  it('spreads the envelope by tan(19.47deg) per metre of travel', () => {
    // 10 s at 4 m/s is 40 m astern, so the arm is 40*tan(19.47) off the track.
    expect(kelvinHalfWidth(10, 4, 1e6)).toBeCloseTo(40 * KELVIN_SPREAD, 9)
  })

  it('honours the ceiling and the transom-beam floor', () => {
    expect(kelvinHalfWidth(1000, 10, 22)).toBe(22)
    // At the transom the mathematical envelope is a point; the disturbance is
    // not, so the floor is what keeps the wake attached to the boat.
    expect(kelvinHalfWidth(0, 3, 22, 1.35)).toBe(1.35)
  })

  it('never returns a negative width for a stopped or reversing boat', () => {
    expect(kelvinHalfWidth(5, 0, 22)).toBe(0)
    expect(kelvinHalfWidth(0, 0, 22)).toBe(0)
  })
})

describe('transverseWavelength', () => {
  it('is 2*pi*V^2/g — the wave whose phase speed matches the boat', () => {
    expect(transverseWavelength(3)).toBeCloseTo((2 * Math.PI * 9) / 9.81, 9)
    // The whole point of the formula is that it changes with speed. A fixed
    // wavelength makes every speed look identical, which is exactly what the
    // transverse system exists to prevent.
    expect(transverseWavelength(6)).toBeCloseTo(4 * transverseWavelength(3), 9)
  })

  it('collapses to zero at rest rather than dividing by anything', () => {
    expect(transverseWavelength(0)).toBe(0)
  })
})

describe('createWakeTrail', () => {
  it('sizes its ring from the trail length and the sample interval', () => {
    expect(trailOf().capacity).toBe(16)
  })

  it('records the first sample immediately, then only on the interval', () => {
    const trail = trailOf()
    expect(trail.advance(0, 0, 0, 0, -1, 3)).toBe(true)
    expect(trail.count).toBe(1)
    expect(trail.advance(0.1, 0, -0.3, 0, -1, 3)).toBe(false)
    expect(trail.advance(0.1, 0, -0.6, 0, -1, 3)).toBe(false)
    expect(trail.advance(0.1, 0, -0.9, 0, -1, 3)).toBe(true)
    expect(trail.count).toBe(2)
  })

  it('reads oldest-first and ages each sample by its distance from the head', () => {
    const trail = trailOf()
    for (let i = 0; i < 4; i++) trail.advance(0.25, 0, -i, 0, -1, 3)
    const out = createTrackSample()

    trail.read(0, out)
    const oldest = out.ageS
    trail.read(trail.count - 1, out)
    const newest = out.ageS
    expect(oldest).toBeGreaterThan(newest)
    expect(oldest - newest).toBeCloseTo((trail.count - 1) * trail.intervalS, 9)
  })

  it('keeps reading oldest-first after the ring has wrapped', () => {
    // The failure this guards is spectacular rather than subtle: if the ring's
    // wrap leaked into the read order, the ribbon would connect its newest row
    // to its oldest and draw a band of triangles across the whole ocean.
    const trail = trailOf()
    for (let i = 0; i < 40; i++) trail.advance(0.25, i, 0, 1, 0, 3)
    expect(trail.count).toBe(trail.capacity)

    const out = createTrackSample()
    let previousX = -Infinity
    let previousAge = Infinity
    for (let i = 0; i < trail.count; i++) {
      trail.read(i, out)
      expect(out.x).toBeGreaterThan(previousX)
      expect(out.ageS).toBeLessThan(previousAge)
      previousX = out.x
      previousAge = out.ageS
    }
  })

  it('leaves an old sample pointing the way the boat was going, not the way it points now', () => {
    // THE defining property of a wake. Sail north, then turn east: the samples
    // laid down before the turn must still carry the northward heading, or the
    // whole wedge swings round with the bow — an instant tell.
    const trail = trailOf()
    trail.advance(0, 0, 0, 0, -1, 3)
    trail.advance(0.25, 0, -1, 0, -1, 3)
    trail.advance(0.25, 1, -1, 1, 0, 3)

    const out = createTrackSample()
    trail.read(0, out)
    expect(out.fx).toBeCloseTo(0, 9)
    expect(out.fz).toBeCloseTo(-1, 9)
    trail.read(trail.count - 1, out)
    expect(out.fx).toBeCloseTo(1, 9)
    expect(out.fz).toBeCloseTo(0, 9)
  })

  it('holds the last good heading when the boat is barely making way', () => {
    // Normalising a near-zero direction vector is how a wake ends up with one
    // frame of cross-sections pointing somewhere random.
    const trail = trailOf()
    trail.advance(0, 0, 0, 0, -1, 3)
    trail.advance(0.25, 0, -1, 1e-9, 1e-9, 0.001)

    const out = createTrackSample()
    trail.read(trail.count - 1, out)
    expect(out.fx).toBeCloseTo(0, 9)
    expect(out.fz).toBeCloseTo(-1, 9)
    expect(Number.isFinite(out.fx)).toBe(true)
  })

  it('accumulates transverse phase monotonically along the track', () => {
    const trail = trailOf()
    for (let i = 0; i < 6; i++) trail.advance(0.25, 0, -i, 0, -1, 3)

    const out = createTrackSample()
    let previous = -Infinity
    for (let i = 0; i < trail.count; i++) {
      trail.read(i, out)
      expect(out.phaseCycles).toBeGreaterThanOrEqual(previous)
      previous = out.phaseCycles
    }

    // One sample of travel is 0.25 s at 3 m/s = 0.75 m, against a 5.77 m
    // transverse wavelength: an eighth of a cycle. Stored as a running integral
    // precisely so that changing speed cannot make the arcs slide.
    trail.read(trail.count - 2, out)
    const a = out.phaseCycles
    trail.read(trail.count - 1, out)
    expect(out.phaseCycles - a).toBeCloseTo(1 / transverseWavelength(3), 6)
  })

  it('does not advance phase while stopped, so the arcs do not creep', () => {
    const trail = trailOf()
    trail.advance(0, 5, 5, 0, -1, 0)
    for (let i = 0; i < 5; i++) trail.advance(0.25, 5, 5, 0, -1, 0)

    const out = createTrackSample()
    trail.read(0, out)
    const first = out.phaseCycles
    trail.read(trail.count - 1, out)
    expect(out.phaseCycles).toBe(first)
  })

  it('clear() drops the history so a teleport cannot stretch a wake across the world', () => {
    const trail = trailOf()
    for (let i = 0; i < 8; i++) trail.advance(0.25, i, 0, 1, 0, 3)
    trail.clear()
    expect(trail.count).toBe(0)
    expect(trail.advance(0, 900, 900, 1, 0, 3)).toBe(true)
    expect(trail.count).toBe(1)
  })

  it('survives a non-finite speed without poisoning the ring', () => {
    const trail = trailOf()
    trail.advance(0, 0, 0, 0, -1, Number.NaN)
    const out = createTrackSample()
    trail.read(0, out)
    expect(Number.isFinite(out.speedMs)).toBe(true)
    expect(out.speedMs).toBe(0)
  })
})
