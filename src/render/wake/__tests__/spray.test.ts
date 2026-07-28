import type { BufferAttribute } from 'three'
import { describe, expect, it } from 'vitest'
import { RENDER_PARAMS } from '../../renderParams'
import { createSpray, type SprayEmitInput } from '../spray'

/**
 * Spray is graded on TIMING, not on the shape of a droplet. A puff that fires on
 * a timer reads as a smoke machine bolted to the bow no matter how good the
 * particles look; a burst that fires when the stem is genuinely buried reads as
 * water even if each droplet is a blurred dot. So the assertions here are all
 * about when it emits and when it refuses to.
 */

const W = RENDER_PARAMS.wake

/**
 * Ghosting along: too slow for the continuous bow stream, wind below the
 * spindrift threshold, bow dry. The baseline against which every emission
 * source has to prove itself.
 */
const calm = (over: Partial<SprayEmitInput> = {}): SprayEmitInput => ({
  bowX: 0,
  bowY: 0,
  bowZ: 0,
  forwardX: 0,
  forwardZ: -1,
  speedMs: 0.6,
  bowSubmergenceM: 0,
  heelRad: 0.2,
  windSpeedMs: 4,
  downwindX: 0,
  downwindZ: 1,
  ...over,
})

/** Pressed up and making way, but with a dry bow. */
const driving = (over: Partial<SprayEmitInput> = {}): SprayEmitInput =>
  calm({ speedMs: W.fullSpeedMs, ...over })

describe('createSpray', () => {
  it('emits nothing while ghosting along with a dry bow in light air', () => {
    const spray = createSpray()
    for (let i = 0; i < 30; i++) spray.update(1 / 60, calm())
    expect(spray.liveCount).toBe(0)
  })

  it('sheets continuously off the bow once the boat is pressed', () => {
    // Impacts are not the only source. A hull driving hard throws water off the
    // crest it is making the whole time, and a system that only fires on
    // discrete slams leaves the boat bone dry between waves.
    const spray = createSpray()
    for (let i = 0; i < 30; i++) spray.update(1 / 60, driving())
    expect(spray.liveCount).toBeGreaterThan(5)
  })

  it('scales the continuous stream with speed squared', () => {
    // What a hull throws goes as V^2, so half speed is a quarter of the spray —
    // the same law the bow wave's own height follows.
    const count = (speedMs: number): number => {
      const spray = createSpray()
      for (let i = 0; i < 60; i++) spray.update(1 / 60, calm({ speedMs }))
      return spray.liveCount
    }
    const full = count(W.fullSpeedMs)
    const half = count(W.fullSpeedMs * 0.5)
    expect(half).toBeLessThan(full * 0.45)
    expect(full).toBeGreaterThan(0)
  })

  it('bursts when the stem buries with way on', () => {
    const spray = createSpray()
    spray.update(1 / 60, driving())
    const before = spray.liveCount
    spray.update(1 / 60, driving({ bowSubmergenceM: W.sprayImpactM * 2 }))
    expect(spray.liveCount - before).toBeGreaterThan(W.sprayBurst * 0.5)
  })

  it('refuses to burst on a boat that is not making way', () => {
    // A hull rising and falling at anchor buries its bow constantly and throws
    // no spray at all. Without the speed gate the spray system fires hardest
    // exactly when the boat is doing nothing.
    const spray = createSpray()
    spray.update(1 / 60, calm({ speedMs: 0.2 }))
    spray.update(1 / 60, calm({ speedMs: 0.2, bowSubmergenceM: W.sprayImpactM * 4 }))
    expect(spray.liveCount).toBe(0)
  })

  it('fires one burst per burial, not one per frame it stays buried', () => {
    // The latch is what separates spray from fog. A long burial is one impact.
    // Measured against the continuous stream's own rate: staying buried must add
    // no more than another frame or two of ordinary sheeting.
    const spray = createSpray()
    spray.update(1 / 60, driving())
    const beforeBurst = spray.liveCount
    spray.update(1 / 60, driving({ bowSubmergenceM: W.sprayImpactM * 2 }))
    const burst = spray.liveCount - beforeBurst
    const held = spray.liveCount
    for (let i = 0; i < 8; i++) {
      spray.update(1 / 60, driving({ bowSubmergenceM: W.sprayImpactM * 2 }))
    }
    expect(spray.liveCount - held).toBeLessThan(burst * 0.4)
  })

  it('re-arms once the bow comes clear', () => {
    const spray = createSpray()
    spray.update(1 / 60, driving())
    spray.update(1 / 60, driving({ bowSubmergenceM: W.sprayImpactM * 2 }))
    const first = spray.liveCount
    spray.update(1 / 60, driving({ bowSubmergenceM: 0 }))
    spray.update(1 / 60, driving({ bowSubmergenceM: W.sprayImpactM * 2 }))
    expect(spray.liveCount - first).toBeGreaterThan(W.sprayBurst * 0.4)
  })

  it('expires droplets and parks them out of frame', () => {
    const spray = createSpray()
    spray.update(1 / 60, driving())
    spray.update(1 / 60, driving({ bowSubmergenceM: W.sprayImpactM * 2 }))
    expect(spray.liveCount).toBeGreaterThan(0)
    // Well past the longest lifetime.
    for (let i = 0; i < 200; i++) spray.update(1 / 30, calm())
    expect(spray.liveCount).toBe(0)

    const y = (spray.points.geometry.getAttribute('position') as BufferAttribute)
      .array as Float32Array
    const life = (spray.points.geometry.getAttribute('aLife') as BufferAttribute)
      .array as Float32Array
    for (let i = 0; i < life.length; i++) {
      expect(life[i]).toBe(0)
      expect(y[i * 3 + 1]).toBeLessThan(-100)
    }
  })

  it('blows spindrift once the wind is over the threshold', () => {
    const spray = createSpray()
    for (let i = 0; i < 60; i++) {
      spray.update(1 / 60, calm({ windSpeedMs: W.spindriftWindMs * 2 }))
    }
    expect(spray.liveCount).toBeGreaterThan(10)
  })

  it('carries a fractional emission rate across frames instead of truncating it away', () => {
    // At a rate below one droplet per frame, flooring every frame emits exactly
    // nothing forever — a silent failure that only shows up as "the spindrift
    // never appears at moderate wind".
    const spray = createSpray()
    const barely = W.spindriftWindMs * 1.02
    for (let i = 0; i < 240; i++) spray.update(1 / 60, calm({ windSpeedMs: barely }))
    expect(spray.liveCount).toBeGreaterThan(0)
  })

  it('reuses one fixed pool — no growth, no per-frame allocation', () => {
    const spray = createSpray()
    const buffer = (spray.points.geometry.getAttribute('position') as BufferAttribute)
      .array as Float32Array
    expect(buffer.length).toBe(W.sprayCount * 3)

    for (let i = 0; i < 400; i++) {
      spray.update(1 / 60, driving({ bowSubmergenceM: i % 2 ? W.sprayImpactM * 3 : 0 }))
    }
    expect(spray.liveCount).toBeLessThanOrEqual(W.sprayCount)
    expect(
      (spray.points.geometry.getAttribute('position') as BufferAttribute).array,
    ).toBe(buffer)
  })

  it('keeps every droplet finite through a burst and a long flight', () => {
    const spray = createSpray()
    spray.update(1 / 60, driving())
    spray.update(1 / 60, driving({ bowSubmergenceM: W.sprayImpactM * 3, windSpeedMs: 18 }))
    for (let i = 0; i < 60; i++) spray.update(1 / 60, driving({ windSpeedMs: 18 }))
    const p = (spray.points.geometry.getAttribute('position') as BufferAttribute)
      .array as Float32Array
    for (let i = 0; i < p.length; i++) expect(Number.isFinite(p[i])).toBe(true)
  })

  it('is deterministic, so two captures of the same instant match', () => {
    // The capture harness's entire value is that two runs are comparable, and a
    // Math.random emitter would break that for the one layer whose job is to
    // look irregular. The hash counter is per-system, so two systems driven
    // through the same frames must agree droplet for droplet.
    const run = (): number[] => {
      const spray = createSpray()
      spray.update(1 / 60, driving())
      spray.update(1 / 60, driving({ bowSubmergenceM: W.sprayImpactM * 2, windSpeedMs: 18 }))
      for (let i = 0; i < 20; i++) spray.update(1 / 60, driving({ windSpeedMs: 18 }))
      const p = (spray.points.geometry.getAttribute('position') as BufferAttribute)
        .array as Float32Array
      return Array.from(p.slice(0, 300))
    }
    expect(run()).toEqual(run())
  })
})
