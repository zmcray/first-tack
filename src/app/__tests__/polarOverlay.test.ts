import { describe, expect, it } from 'vitest'
import {
  createPolarOverlayModel,
  polarTargetSpeedKn,
  polarPoint,
  normalizeTwaDeg,
  POLAR_VIEWBOX,
} from '../polarOverlay'

describe('normalizeTwaDeg', () => {
  it('folds any true wind angle to an absolute 0..180 degree angle', () => {
    expect(normalizeTwaDeg(0)).toBe(0)
    expect(normalizeTwaDeg(45)).toBe(45)
    expect(normalizeTwaDeg(-45)).toBe(45)
    expect(normalizeTwaDeg(225)).toBe(135)
    expect(normalizeTwaDeg(-225)).toBe(135)
    expect(normalizeTwaDeg(540)).toBe(180)
  })
})

describe('polarTargetSpeedKn', () => {
  it('keeps the no-go zone slow and reaches fastest near beam reach', () => {
    const twsKn = 12
    expect(polarTargetSpeedKn(20, twsKn)).toBe(0)
    expect(polarTargetSpeedKn(45, twsKn)).toBeGreaterThan(0)
    expect(polarTargetSpeedKn(90, twsKn)).toBeGreaterThan(polarTargetSpeedKn(45, twsKn))
    expect(polarTargetSpeedKn(90, twsKn)).toBeGreaterThan(polarTargetSpeedKn(160, twsKn))
  })

  it('scales target speed with true wind speed without exceeding the hull-speed cap', () => {
    expect(polarTargetSpeedKn(90, 8)).toBeLessThan(polarTargetSpeedKn(90, 14))
    expect(polarTargetSpeedKn(90, 30)).toBeLessThanOrEqual(6.2)
  })
})

describe('polarPoint', () => {
  it('places starboard and port wind angles symmetrically around the centerline', () => {
    const starboard = polarPoint(60, 0.75)
    const port = polarPoint(-60, 0.75)

    expect(starboard.x).toBeGreaterThan(POLAR_VIEWBOX.center)
    expect(port.x).toBeLessThan(POLAR_VIEWBOX.center)
    expect(starboard.x - POLAR_VIEWBOX.center).toBeCloseTo(POLAR_VIEWBOX.center - port.x, 6)
    expect(starboard.y).toBeCloseTo(port.y, 6)
  })

  it('clamps the plotted speed fraction inside the viewbox radius', () => {
    const point = polarPoint(90, 4)
    expect(point.x).toBeLessThanOrEqual(POLAR_VIEWBOX.center + POLAR_VIEWBOX.radius)
  })
})

describe('createPolarOverlayModel', () => {
  it('reports live efficiency at the current angle', () => {
    const model = createPolarOverlayModel({ twaDeg: 90, twsKn: 12, speedKn: 3 })

    expect(model.targetSpeedKn).toBeGreaterThan(3)
    expect(model.efficiencyPct).toBeGreaterThan(0)
    expect(model.efficiencyPct).toBeLessThan(100)
    expect(model.targetPathD).toContain('M ')
  })

  it('treats no-go live speed as zero target efficiency instead of dividing by zero', () => {
    const model = createPolarOverlayModel({ twaDeg: 15, twsKn: 12, speedKn: 1.5 })

    expect(model.targetSpeedKn).toBe(0)
    expect(model.efficiencyPct).toBe(0)
  })
})
