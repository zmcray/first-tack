import { Scene, Vector3 } from 'three'
import { describe, expect, it } from 'vitest'
import { createSimulator } from '../../sim'
import { createProceduralSloop } from '../boat/proceduralSloop'
import { createWindViz, type WindLayer } from '../windViz'

/**
 * Wind viz is GPU-side but constructs headlessly (no renderer needed), like
 * createBuoys / createProceduralSloop. These cover the subsystem contract:
 * default-minimal layer state, toggle plumbing, and a no-throw update/dispose
 * driven by a real sim frame. Per-cue geometry + sign behavior are asserted in
 * the cue-specific units (wedge, arrows, telltales, particles).
 */

const freshFrame = () => {
  const sim = createSimulator()
  sim.stepN(30)
  return { frame: sim.frame(), env: sim.env }
}

describe('createWindViz', () => {
  it('starts default-minimal: wedge + telltales + true wind on; apparent + particles off', () => {
    const viz = createWindViz(new Scene(), createProceduralSloop())
    expect(viz.isLayerOn('wedge')).toBe(true)
    expect(viz.isLayerOn('telltales')).toBe(true)
    expect(viz.isLayerOn('arrows')).toBe(true) // always on, no HUD toggle
    for (const layer of ['apparent', 'particles'] as WindLayer[]) {
      expect(viz.isLayerOn(layer)).toBe(false)
    }
    viz.dispose()
  })

  it('toggles a single layer independently', () => {
    const viz = createWindViz(new Scene(), createProceduralSloop())
    viz.setLayer('particles', true)
    expect(viz.isLayerOn('particles')).toBe(true)
    expect(viz.isLayerOn('wedge')).toBe(true) // unaffected
    viz.setLayer('wedge', false)
    expect(viz.isLayerOn('wedge')).toBe(false)
    expect(viz.isLayerOn('particles')).toBe(true)
    viz.dispose()
  })

  it('drives each cue object visibility from the layer state', () => {
    const scene = new Scene()
    const viz = createWindViz(scene, createProceduralSloop())
    const wedge = scene.getObjectByName('no-go-wedge')!
    const particles = scene.getObjectByName('wind-particles')!
    expect(wedge.visible).toBe(true) // wedge default on
    expect(particles.visible).toBe(false) // particles default off
    viz.setLayer('wedge', false)
    viz.setLayer('particles', true)
    expect(wedge.visible).toBe(false)
    expect(particles.visible).toBe(true)
    viz.dispose()
  })

  it('update does not throw on a real sim frame', () => {
    const viz = createWindViz(new Scene(), createProceduralSloop())
    const { frame, env } = freshFrame()
    expect(() => viz.update(1 / 60, frame, env, new Vector3())).not.toThrow()
    viz.dispose()
  })

  it('dispose is idempotent', () => {
    const viz = createWindViz(new Scene(), createProceduralSloop())
    expect(() => {
      viz.dispose()
      viz.dispose()
    }).not.toThrow()
  })
})
