import { describe, expect, it } from 'vitest'
import { createSimulator } from '../index'
import { boomAngleForSheet, boomRender, sailForce } from '../forces'
import { DEFAULT_PARAMS } from '../params'
import { heelPointOfSailFactor } from '../integrator'
import { toRad } from '../vec'
import type { RelativeWind } from '../wind'

const sail = DEFAULT_PARAMS.main
const wind = (angleRad: number): RelativeWind => ({ speed: 6, angleRad })

describe('boomAngleForSheet', () => {
  it('eases fully open at sheet 0', () => {
    expect(boomAngleForSheet(0, sail)).toBeCloseTo(sail.boomMaxRad, 12)
  })

  it('hauls to the min angle at sheet 1', () => {
    expect(boomAngleForSheet(1, sail)).toBeCloseTo(sail.boomMinRad, 12)
  })

  it('is monotonic: more sheet means less boom angle', () => {
    expect(boomAngleForSheet(0.25, sail)).toBeGreaterThan(boomAngleForSheet(0.75, sail))
  })

  it('clamps out-of-range sheet inputs', () => {
    expect(boomAngleForSheet(-1, sail)).toBeCloseTo(sail.boomMaxRad, 12)
    expect(boomAngleForSheet(2, sail)).toBeCloseTo(sail.boomMinRad, 12)
  })
})

describe('continuous sail-flow feedback', () => {
  const sheet = 0.5
  const boom = boomAngleForSheet(sheet, sail)
  const forceAtAlpha = (alphaRad: number, speed = 6) =>
    sailForce({ speed, angleRad: boom + alphaRad }, sheet, sail, DEFAULT_PARAMS.rhoAir, 0)

  it('fades luff severity monotonically as flow attaches across the luff band', () => {
    const barelyDrawing = forceAtAlpha(toRad(3))
    const filling = forceAtAlpha(toRad(9))
    const attached = forceAtAlpha(toRad(18))
    expect(barelyDrawing.luffSeverity).toBeGreaterThan(filling.luffSeverity)
    expect(filling.luffSeverity).toBeGreaterThan(attached.luffSeverity)
    expect(attached.luffSeverity).toBe(0)
  })

  it('increases separation severity progressively beyond sail stall', () => {
    const attached = forceAtAlpha(toRad(24))
    const separating = forceAtAlpha(toRad(36))
    const stalled = forceAtAlpha(toRad(50))
    expect(attached.stallSeverity).toBe(0)
    expect(separating.stallSeverity).toBeGreaterThan(attached.stallSeverity)
    expect(stalled.stallSeverity).toBeGreaterThan(separating.stallSeverity)
  })

  it('is symmetric across tacks and silent without enough apparent flow', () => {
    const starboard = sailForce({ speed: 6, angleRad: boom + toRad(6) }, sheet, sail, DEFAULT_PARAMS.rhoAir, 0)
    const port = sailForce({ speed: 6, angleRad: -(boom + toRad(6)) }, sheet, sail, DEFAULT_PARAMS.rhoAir, 0)
    expect(starboard.luffSeverity).toBeCloseTo(port.luffSeverity, 12)
    expect(starboard.stallSeverity).toBeCloseTo(port.stallSeverity, 12)

    const calm = forceAtAlpha(0, 0)
    expect(calm.luffSeverity).toBe(0)
    expect(calm.stallSeverity).toBe(0)
  })

  it('separates a DRAWING stalled sail from a flogging one via drag pressure', () => {
    // The distinction the renderer needs, keyed on point of sail rather than
    // alpha: an over-trimmed close-hauled sail stalls visibly (the teaching
    // cue), while a deep reach is pressed solid however it is trimmed.
    const atApparent = (deg: number) =>
      sailForce({ speed: 6, angleRad: toRad(deg) }, sheet, sail, DEFAULT_PARAMS.rhoAir, 0)

    expect(atApparent(35).dragPressure).toBe(0) // close hauled: still a wing
    expect(atApparent(90).dragPressure).toBe(0) // beam reach: onset
    expect(atApparent(120).dragPressure).toBe(1) // broad reach: pure drag
    expect(atApparent(133).dragPressure).toBe(1) // the screenshot's heading
    expect(atApparent(105).dragPressure).toBeCloseTo(0.5, 6) // continuous between

    // Mirror image on the other tack — nothing here may favour one side.
    expect(atApparent(-133).dragPressure).toBe(1)

    // An over-trimmed close reach must STILL read as stalled, undamped: hard
    // sheet (boom ~6deg) against a 50deg apparent is ~44deg alpha, well past stall.
    const overTrimmed = sailForce({ speed: 6, angleRad: toRad(50) }, 1, sail, DEFAULT_PARAMS.rhoAir, 0)
    expect(overTrimmed.stallSeverity).toBeGreaterThan(0)
    expect(overTrimmed.dragPressure).toBe(0) // so the renderer does not quiet it
  })

  it('keeps backed sails drag-driven, finite, and mirror-symmetric', () => {
    const backedStarboard = sailForce(
      { speed: 6, angleRad: boom * 0.5 },
      sheet,
      sail,
      DEFAULT_PARAMS.rhoAir,
      0,
    )
    const backedPort = sailForce(
      { speed: 6, angleRad: -boom * 0.5 },
      sheet,
      sail,
      DEFAULT_PARAMS.rhoAir,
      0,
    )

    expect(backedStarboard.alpha).toBeLessThanOrEqual(0)
    expect(backedStarboard.luffing).toBe(true)
    expect(backedStarboard.luffSeverity).toBe(1)
    expect(backedStarboard.attachment).toBe(0)
    expect(Math.hypot(backedStarboard.force.x, backedStarboard.force.y)).toBeGreaterThan(0)
    expect(backedStarboard.force.x).toBeLessThan(0)
    expect(backedStarboard.force.x).toBeCloseTo(backedPort.force.x, 12)
    expect(backedStarboard.force.y).toBeCloseTo(-backedPort.force.y, 12)
  })
})

describe('boomRender (signed, leeward)', () => {
  const limit = boomAngleForSheet(0.5, sail)

  it('centers the boom head-to-wind', () => {
    expect(boomRender(wind(0), 0.5, sail)).toBeCloseTo(0, 12)
  })

  it('throws the boom to PORT (negative) when wind is from starboard', () => {
    // filled: |angle| well past the sheet limit -> boom sits at the limit, leeward
    const r = boomRender(wind(limit + 0.4), 0.5, sail)
    expect(r).toBeLessThan(0)
    expect(Math.abs(r)).toBeCloseTo(limit, 12)
  })

  it('throws the boom to STARBOARD (positive) when wind is from port', () => {
    const r = boomRender(wind(-(limit + 0.4)), 0.5, sail)
    expect(r).toBeGreaterThan(0)
    expect(Math.abs(r)).toBeCloseTo(limit, 12)
  })

  it('is symmetric across the two tacks', () => {
    expect(boomRender(wind(1.2), 0.5, sail)).toBeCloseTo(-boomRender(wind(-1.2), 0.5, sail), 12)
  })

  it('weathervanes to the apparent-wind line when luffing (angle inside the limit)', () => {
    const pinch = limit * 0.5 // wind forward of the boom limit -> sail luffs
    expect(Math.abs(boomRender(wind(pinch), 0.5, sail))).toBeCloseTo(pinch, 12)
  })

  it('eased boom (low sheet) swings wider than a hauled one when filled', () => {
    const beam = wind(Math.PI / 2)
    expect(Math.abs(boomRender(beam, 0.1, sail))).toBeGreaterThan(
      Math.abs(boomRender(beam, 0.9, sail)),
    )
  })
})

describe('Simulator.frame()', () => {
  it('lazily returns a frame with rig pose before any step', () => {
    const sim = createSimulator()
    const f = sim.frame()
    expect(f.rig).toBeDefined()
    expect(Number.isFinite(f.rig.mainBoomRad)).toBe(true)
    expect(Number.isFinite(f.rig.jibBoomRad)).toBe(true)
  })

  it('returns the stepped frame, and rig matches the boom helper (one source of truth)', () => {
    const sim = createSimulator({
      initial: { heading: Math.PI / 2 },
      env: { windFromRad: 0, windSpeedMs: 6 },
      controls: { rudder: 0, mainSheet: 0.5, jibSheet: 0.5 },
    })
    sim.stepN(1)
    const f = sim.frame()
    expect(f.rig.mainBoomRad).toBeCloseTo(boomRender(f.apparent, 0.5, sim.params.main), 12)
    expect(f.rig.jibBoomRad).toBeCloseTo(boomRender(f.apparent, 0.5, sim.params.jib), 12)
  })

  it('keeps the boom to leeward on a settled beam reach', () => {
    // Heading east, wind from the north: wind is over the port bow, so the
    // boom must lie to starboard (positive). Sail a few seconds to settle.
    const sim = createSimulator({
      initial: { heading: Math.PI / 2 },
      env: { windFromRad: 0, windSpeedMs: 6 },
      controls: { rudder: 0, mainSheet: 0.5, jibSheet: 0.5 },
    })
    sim.stepN(120)
    const f = sim.frame()
    // wind stays over the port bow (negative apparent angle)...
    expect(f.apparent.angleRad).toBeLessThan(0)
    // ...so the boom lies to starboard (positive), i.e. to leeward.
    expect(f.rig.mainBoomRad).toBeGreaterThan(0)
  })
})

describe('heelPointOfSailFactor', () => {
  const start = toRad(90)
  const end = toRad(140)

  it('is full (1) close-hauled through a beam reach', () => {
    expect(heelPointOfSailFactor(toRad(40), start, end)).toBe(1)
    expect(heelPointOfSailFactor(toRad(90), start, end)).toBe(1)
  })

  it('is zero on a run (at or beyond the end angle)', () => {
    expect(heelPointOfSailFactor(toRad(140), start, end)).toBe(0)
    expect(heelPointOfSailFactor(toRad(175), start, end)).toBe(0)
  })

  it('ramps linearly across the broad-reach band', () => {
    expect(heelPointOfSailFactor(toRad(115), start, end)).toBeCloseTo(0.5, 6) // midpoint
    expect(heelPointOfSailFactor(toRad(120), start, end)).toBeCloseTo(0.4, 6)
  })

  it('is symmetric in tack (sign of TWA does not matter)', () => {
    expect(heelPointOfSailFactor(toRad(-120), start, end)).toBeCloseTo(
      heelPointOfSailFactor(toRad(120), start, end),
      12,
    )
  })
})
