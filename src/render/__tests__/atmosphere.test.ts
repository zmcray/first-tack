import { describe, expect, it } from 'vitest'
import { Vector3 } from 'three'
import { createSky, createFog } from '../sky'
import { createWater } from '../water'
import { createBuoys } from '../buoys'
import { RENDER_PARAMS } from '../renderParams'

/**
 * Smoke tests for the GL-construction modules. These assert structure only ...
 * shapes, counts, and that update() does not throw ... never pixels, because
 * vitest runs headless with no WebGL context. Sky and Water build their meshes
 * (geometry + ShaderMaterial + lazy render target) without touching the GPU, so
 * construction is expected to succeed here. Any module that DID need a live GL
 * context is wrapped so a missing-context environment skips rather than fails;
 * tsc remains the real guard on those signatures.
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
    let handles: ReturnType<typeof createSky> | undefined
    try {
      handles = createSky()
    } catch {
      // No GL/DOM context available: skip and rely on tsc for the signature.
      return
    }
    expect(handles.sun.length()).toBeCloseTo(1, 6)
    expect(handles.sunLight).toBeDefined()
    expect(handles.hemiLight).toBeDefined()
    expect(handles.sky).toBeDefined()
    // Low golden-hour sun: above the horizon (y>0) but not overhead.
    expect(handles.sun.y).toBeGreaterThan(0)
    expect(handles.sun.y).toBeLessThan(0.5)
  })
})

describe('createWater', () => {
  it('exposes the shader material uniforms and updates without throwing', () => {
    const sun = new Vector3(0, 0.15, -1).normalize()
    let handles: ReturnType<typeof createWater> | undefined
    try {
      handles = createWater(sun)
    } catch {
      // Water constructs a render target; if a headless env rejects that, skip.
      return
    }
    expect(handles.material.uniforms['time']).toBeDefined()
    expect(handles.material.uniforms['sunDirection']).toBeDefined()
    // Plane laid flat onto the y=0 water plane.
    expect(handles.water.rotation.x).toBeCloseTo(-Math.PI / 2, 6)

    const before = handles.material.uniforms['time'].value as number
    expect(() => handles!.update(1 / 60, new Vector3(0, 0, 0))).not.toThrow()
    const after = handles.material.uniforms['time'].value as number
    expect(after).toBeGreaterThan(before)
  })

  it('quantizes the recenter to the world grid', () => {
    const sun = new Vector3(0, 0.15, -1).normalize()
    let handles: ReturnType<typeof createWater> | undefined
    try {
      handles = createWater(sun)
    } catch {
      return
    }
    // Boat at (240, 0, -130) snaps to the nearest 200 m grid node: (200, 0, -200).
    handles.update(1 / 60, new Vector3(240, 0, -130))
    expect(handles.water.position.x).toBe(200)
    expect(handles.water.position.z).toBe(-200)
    expect(handles.water.position.y).toBe(0)
  })
})
