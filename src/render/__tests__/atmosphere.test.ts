import { describe, expect, it } from 'vitest'
import { Vector3 } from 'three'
import { createSky, createFog } from '../sky'
import { createOcean, oceanWaveTable } from '../ocean'
import { createBuoys } from '../buoys'
import { RENDER_PARAMS } from '../renderParams'

/**
 * Smoke tests for the GL-construction modules. These assert structure only ...
 * shapes, counts, and that update() does not throw ... never pixels, because
 * vitest runs headless with no WebGL context. Sky and Water build their meshes
 * (geometry + ShaderMaterial + lazy render target) without touching the GPU, so
 * construction MUST succeed here — a construction throw is a real regression
 * and fails the suite (MCR-497: no silent try/catch-return skips).
 */

describe('createBuoys', () => {
  it('returns a named group of three buoys', () => {
    const buoys = createBuoys()
    expect(buoys.name).toBe('buoys')
    expect(buoys.children).toHaveLength(3)
  })

  it('places every buoy at the waterline (y=0) and world-anchored', () => {
    const buoys = createBuoys()
    for (const buoy of buoys.children) {
      expect(buoy.position.y).toBe(0)
    }
  })

  it('gives each buoy a float and a topmark', () => {
    const buoys = createBuoys()
    for (const buoy of buoys.children) {
      expect(buoy.children).toHaveLength(2)
    }
  })
})

describe('createFog', () => {
  it('returns exponential fog at the configured density (decoupled from tuning)', () => {
    const fog = createFog()
    expect(fog.density).toBe(RENDER_PARAMS.fog.density)
    expect(fog.color.getHex()).toBe(RENDER_PARAMS.fog.color)
  })
})

describe('createSky', () => {
  it('returns a normalized sun direction and defined lights', () => {
    const handles = createSky()
    expect(handles.sun.length()).toBeCloseTo(1, 6)
    expect(handles.sunLight).toBeDefined()
    expect(handles.hemiLight).toBeDefined()
    expect(handles.sky).toBeDefined()
    // Low golden-hour sun: above the horizon (y>0) but not overhead.
    expect(handles.sun.y).toBeGreaterThan(0)
    expect(handles.sun.y).toBeLessThan(0.5)
  })
})

describe('createOcean', () => {
  const sun = (): Vector3 => new Vector3(0, 0.15, -1).normalize()

  it('exposes the shader uniforms and advances wave time on update', () => {
    const ocean = createOcean(sun())
    expect(ocean.material.uniforms['uWaves']).toBeDefined()
    expect(ocean.material.uniforms['uSunDirection']).toBeDefined()
    // The disc is authored directly in the XZ plane; a rotation would silently
    // reinterpret the wave field's world-space directions.
    expect(ocean.mesh.rotation.x).toBe(0)

    expect(() => ocean.update(1 / 60, new Vector3(0, 0, 0))).not.toThrow()
    expect(ocean.material.uniforms['uWaveTime'].value).toBeCloseTo(1 / 60, 8)
    ocean.dispose()
  })

  it('drives the wave field from the sim environment it is handed', () => {
    const ocean = createOcean(sun())
    ocean.update(1 / 60, new Vector3(), 0.4, { windSpeedMs: 14, windFromRad: 1.2 })
    expect(ocean.params.windSpeedMs).toBe(14)
    // Waves travel downwind: the heading is the reciprocal of the wind bearing.
    expect(ocean.params.waveHeadingRad).toBeCloseTo(1.2 + Math.PI, 10)
    expect(ocean.params.chop).toBe(0.4)
    ocean.dispose()
  })

  it('uploads the CPU wave table to the GPU uniform without repacking it', () => {
    const ocean = createOcean(sun())
    ocean.update(1 / 60, new Vector3(), 0, { windSpeedMs: 11, windFromRad: 0.3 })
    const uploaded = ocean.material.uniforms['uWaves'].value as Float32Array
    // Identity, not equality: the shader reads the very buffer the CPU sums.
    expect(uploaded).toBe(oceanWaveTable(ocean.params).data)
    ocean.dispose()
  })

  it('never lets an infinite sea be frustum-culled out of the frame', () => {
    const ocean = createOcean(sun())
    expect(ocean.mesh.frustumCulled).toBe(false)
    ocean.dispose()
  })
})
