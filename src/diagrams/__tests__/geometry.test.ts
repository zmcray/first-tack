import { describe, expect, it } from 'vitest'
import { NO_GO_HALF_ANGLE_RAD, pointOfSail } from '../../sim'
import { bandSectors, polarToSvg, svgVectorToAngle, windReadingFromPointer } from '../geometry'

const C = { x: 100, y: 100 }
const HALF_PI = Math.PI / 2

describe('polarToSvg', () => {
  // Angle 0 = straight up (bow/north); + = clockwise; SVG y grows downward.
  it('places angle 0 straight up from center (smaller y)', () => {
    const p = polarToSvg(0, 50, C)
    expect(p.x).toBeCloseTo(100, 9)
    expect(p.y).toBeCloseTo(50, 9)
  })
  it('places +pi/2 (clockwise) to the right / starboard (+x)', () => {
    const p = polarToSvg(HALF_PI, 50, C)
    expect(p.x).toBeCloseTo(150, 9)
    expect(p.y).toBeCloseTo(100, 9)
  })
  it('places pi straight down', () => {
    const p = polarToSvg(Math.PI, 50, C)
    expect(p.x).toBeCloseTo(100, 9)
    expect(p.y).toBeCloseTo(150, 9)
  })
  it('places -pi/2 to the left / port (-x)', () => {
    const p = polarToSvg(-HALF_PI, 50, C)
    expect(p.x).toBeCloseTo(50, 9)
    expect(p.y).toBeCloseTo(100, 9)
  })
})

describe('svgVectorToAngle', () => {
  it('inverts polarToSvg across quadrants', () => {
    for (const a of [0, HALF_PI, Math.PI * 0.75, -HALF_PI, -Math.PI * 0.75]) {
      const p = polarToSvg(a, 50, C)
      expect(svgVectorToAngle(p.x - C.x, p.y - C.y)).toBeCloseTo(a, 9)
    }
  })
  it('maps an up vector to 0 and a right vector to +pi/2', () => {
    expect(svgVectorToAngle(0, -10)).toBeCloseTo(0, 9)
    expect(svgVectorToAngle(10, 0)).toBeCloseTo(HALF_PI, 9)
  })
})

describe('bandSectors — derived by sampling the sim (single source of truth)', () => {
  const sectors = bandSectors()
  it('covers [0, PI] contiguously, starting at no-go', () => {
    expect(sectors[0].band).toBe('no-go')
    expect(sectors[0].startRad).toBe(0)
    expect(sectors[sectors.length - 1].endRad).toBeCloseTo(Math.PI, 9)
    for (let i = 1; i < sectors.length; i++) {
      expect(sectors[i].startRad).toBeCloseTo(sectors[i - 1].endRad, 9)
    }
  })
  it('classifies each sector midpoint as its own band (no re-implementation)', () => {
    for (const s of sectors) {
      expect(pointOfSail((s.startRad + s.endRad) / 2)).toBe(s.band)
    }
  })
  it('pins the no-go edge to the exact sim NO_GO_HALF_ANGLE_RAD (boundary refined, not just sampled)', () => {
    expect(sectors[0].endRad).toBeCloseTo(NO_GO_HALF_ANGLE_RAD, 6)
  })
  it('pins every interior sector edge to the exact sim crossing (painted wedge agrees with the label)', () => {
    const EPS = 1e-4
    for (let i = 0; i < sectors.length - 1; i++) {
      const edge = sectors[i].endRad
      expect(pointOfSail(edge - EPS)).toBe(sectors[i].band)
      expect(pointOfSail(edge + EPS)).toBe(sectors[i + 1].band)
    }
  })
  it('produces the expected ordered bands', () => {
    expect(sectors.map((s) => s.band)).toEqual([
      'no-go',
      'close-hauled',
      'close-reach',
      'beam-reach',
      'broad-reach',
      'run',
    ])
  })
})

describe('windReadingFromPointer', () => {
  it('reads dead-ahead (up) as no-go', () => {
    const r = windReadingFromPointer(0, -50)
    expect(r.angleRad).toBeCloseTo(0, 9)
    expect(r.band).toBe('no-go')
  })
  it('reads abeam-starboard (right) as a beam reach', () => {
    const r = windReadingFromPointer(50, 0)
    expect(r.angleRad).toBeCloseTo(HALF_PI, 9)
    expect(r.band).toBe('beam-reach')
  })
  it('reads dead-astern (down) as a run', () => {
    expect(windReadingFromPointer(0, 50).band).toBe('run')
  })
  it('reads just inside the no-go half-angle as no-go (port side)', () => {
    // a small vector up and slightly left → within the no-go wedge, port side
    const r = windReadingFromPointer(-5, -50)
    expect(r.band).toBe('no-go')
    expect(r.angleRad).toBeLessThan(0) // port = negative
  })
})
