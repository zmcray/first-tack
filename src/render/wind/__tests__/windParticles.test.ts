import { BufferAttribute, Points, Scene, Vector3 } from 'three'
import { describe, expect, it } from 'vitest'
import { createSimulator } from '../../../sim'
import { windFromToThreeYaw } from '../../frameAdapter'
import { RENDER_PARAMS } from '../../renderParams'
import { createWindParticlesCue, wrapParticleZ } from '../windParticles'

const HALF_PI = Math.PI / 2
const R = RENDER_PARAMS.windViz.particles.fieldRadiusM

const aFrame = () => {
  const sim = createSimulator()
  sim.stepN(10)
  return sim.frame()
}

const mount = () => {
  const scene = new Scene()
  const cue = createWindParticlesCue(scene)
  const points = scene.getObjectByName('wind-particles') as Points
  return { scene, cue, points }
}

describe('wrapParticleZ', () => {
  it('leaves a particle inside the field untouched (drift = advance)', () => {
    expect(wrapParticleZ(1, R)).toBeCloseTo(1, 12)
    expect(wrapParticleZ(0, R)).toBeCloseTo(0, 12)
  })

  it('recycles a particle that drifts past the downwind edge to the upwind edge', () => {
    expect(wrapParticleZ(R + 2, R)).toBeCloseTo(R + 2 - 2 * R, 12) // = -R + 2
  })

  it('wraps a value past the upwind edge symmetrically', () => {
    expect(wrapParticleZ(-R - 2, R)).toBeCloseTo(-R - 2 + 2 * R, 12) // = R - 2
  })

  it('keeps every result within [-R, R)', () => {
    for (const z of [-1000, -R, -1, 0, 1, R, 1000]) {
      const w = wrapParticleZ(z, R)
      expect(w).toBeGreaterThanOrEqual(-R)
      expect(w).toBeLessThan(R)
    }
  })

  it('returns z unchanged for a degenerate (zero or negative) field radius (no NaN)', () => {
    expect(wrapParticleZ(5, 0)).toBe(5)
    expect(wrapParticleZ(5, -10)).toBe(5)
  })
})

describe('wind particles', () => {
  it('builds one pooled Points system with the configured count', () => {
    const { points } = mount()
    const attr = points.geometry.getAttribute('position') as BufferAttribute
    expect(attr.count).toBe(RENDER_PARAMS.windViz.particles.count)
  })

  it('orients the field downwind and recenters it on the boat each frame', () => {
    const { cue, points } = mount()
    cue.update(1 / 60, aFrame(), { windSpeedMs: 6, windFromRad: HALF_PI }, new Vector3(8, 0, -3))
    expect(points.rotation.y).toBeCloseTo(windFromToThreeYaw(HALF_PI), 12)
    expect(points.position.x).toBe(8)
    expect(points.position.z).toBe(-3)
  })

  it('advances each particle downwind by windSpeed*scale*dt in place', () => {
    const { cue, points } = mount()
    const attr = points.geometry.getAttribute('position') as BufferAttribute
    const z0 = attr.array[2] // first particle local z
    const v0 = attr.version
    const dt = 1 / 60
    const wind = 6
    cue.update(dt, aFrame(), { windSpeedMs: wind, windFromRad: 0 }, new Vector3())
    const expected = wrapParticleZ(z0 + wind * RENDER_PARAMS.windViz.particles.speedScale * dt, R)
    // The buffer is a Float32Array, so compare at float32 precision (z0 is read
    // back already-rounded; `expected` is computed in float64).
    expect(attr.array[2]).toBeCloseTo(expected, 4)
    // needsUpdate is a write-only setter that bumps .version; assert the bump.
    expect(attr.version).toBeGreaterThan(v0)
  })

  it('does not poison the particle buffer when the wind is non-finite', () => {
    const { cue, points } = mount()
    const attr = points.geometry.getAttribute('position') as BufferAttribute
    cue.update(1 / 60, aFrame(), { windSpeedMs: NaN, windFromRad: 0 }, new Vector3())
    // A NaN drift must be skipped: NaN in the buffer would be permanent.
    expect((attr.array as Float32Array).every(Number.isFinite)).toBe(true)
  })

  it('frees its geometry + material on dispose (the Points sweep trap)', () => {
    const { scene, cue, points } = mount()
    cue.dispose()
    expect(points.parent).toBeNull()
    expect(scene.getObjectByName('wind-particles')).toBeUndefined()
  })
})
