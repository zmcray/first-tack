import { describe, expect, it } from 'vitest'
import { Vector3 } from 'three'
import {
  CAPTURE_PRESETS,
  FIXED_CAPTURE_DT,
  findPreset,
  resolveLocalOffset,
} from '../capture'
import { ALL_WIND_LAYERS } from '../windViz'

/**
 * The capture harness is the feedback loop the render work is graded through,
 * so a silently-broken preset is worse than no preset: it produces a plausible
 * picture of the wrong thing and the reviewer grades that instead. These tests
 * pin the properties a reviewer implicitly trusts when they look at the sheet.
 */
describe('capture presets', () => {
  it('exposes unique ids', () => {
    const ids = CAPTURE_PRESETS.map((p) => p.id)
    expect(new Set(ids).size).toBe(ids.length)
  })

  it('finds by id and reports unknown ids as undefined', () => {
    expect(findPreset('hero')?.id).toBe('hero')
    expect(findPreset('nope')).toBeUndefined()
  })

  it('keeps every eye above the waterline', () => {
    // A preset whose eye sits at or below y=0 renders the underside of the
    // water plane: a near-black frame that reads as a lighting regression.
    for (const p of CAPTURE_PRESETS) {
      expect(p.eye[1], `${p.id} eye height`).toBeGreaterThan(0.2)
    }
  })

  it('never aims the camera at its own eye position', () => {
    // A degenerate look-at direction makes the view matrix non-finite and the
    // frame comes back blank rather than erroring.
    for (const p of CAPTURE_PRESETS) {
      const d = Math.hypot(
        p.eye[0] - p.target[0],
        p.eye[1] - p.target[1],
        p.eye[2] - p.target[2],
      )
      expect(d, `${p.id} eye→target distance`).toBeGreaterThan(1)
    }
  })

  it('uses plausible lenses and non-negative settle times', () => {
    for (const p of CAPTURE_PRESETS) {
      expect(p.fovDeg, `${p.id} fov`).toBeGreaterThan(20)
      expect(p.fovDeg, `${p.id} fov`).toBeLessThan(110)
      expect(p.seconds, `${p.id} seconds`).toBeGreaterThanOrEqual(0)
    }
  })

  it('only names wind layers that exist', () => {
    for (const p of CAPTURE_PRESETS) {
      for (const layer of p.layers ?? []) {
        expect(ALL_WIND_LAYERS, `${p.id} layer ${layer}`).toContain(layer)
      }
    }
  })

  it('lands capture frames exactly on the 60 Hz physics step', () => {
    expect(FIXED_CAPTURE_DT).toBeCloseTo(1 / 60, 12)
  })
})

describe('resolveLocalOffset', () => {
  const at = (
    local: [number, number, number],
    boat: { x: number; y: number; z: number },
    yaw: number,
  ) => resolveLocalOffset(local, boat, yaw, new Vector3())

  it('is the identity at the origin with zero yaw', () => {
    const v = at([1, 2, 3], { x: 0, y: 0, z: 0 }, 0)
    expect([v.x, v.y, v.z]).toEqual([1, 2, 3])
  })

  it('translates by the boat position', () => {
    const v = at([0, 0, 0], { x: 10, y: 0, z: -4 }, 0)
    expect([v.x, v.y, v.z]).toEqual([10, 0, -4])
  })

  it('rotates the offset about +Y by yaw', () => {
    // A quarter turn maps local -Z (ahead) onto world -X.
    const v = at([0, 0, -1], { x: 0, y: 0, z: 0 }, Math.PI / 2)
    expect(v.x).toBeCloseTo(-1, 10)
    expect(v.z).toBeCloseTo(0, 10)
  })

  it('leaves height untouched by yaw', () => {
    for (const yaw of [0, 1, -2.3, Math.PI]) {
      expect(at([3, 7, -2], { x: 5, y: 0, z: 5 }, yaw).y).toBe(7)
    }
  })

  it('preserves distance from the boat under rotation', () => {
    const local: [number, number, number] = [-7.5, 4.2, 9.5]
    const expected = Math.hypot(...local)
    for (const yaw of [0, 0.7, 2.9, -1.4]) {
      const v = at(local, { x: 12, y: 0, z: -30 }, yaw)
      expect(Math.hypot(v.x - 12, v.y, v.z + 30)).toBeCloseTo(expected, 10)
    }
  })
})
