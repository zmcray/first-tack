import { describe, expect, it } from 'vitest'
import { DEFAULT_WIND_LAYERS, type WindLayer, type WindVizHandles } from '../../render/windViz'
import { applyWindLayers, toggleWindLayer, WIND_LAYERS } from '../windToggles'

const ALL_LAYERS: WindLayer[] = ['wedge', 'arrows', 'apparent', 'telltales', 'particles']
/** True wind is forced on with no control, so it is the one layer not listed. */
const TOGGLEABLE_LAYERS: WindLayer[] = ALL_LAYERS.filter((l) => l !== 'arrows')

describe('wind toggle panel wiring', () => {
  it('exposes exactly one control per toggleable layer (no missing, no extra, no dupes)', () => {
    const controlled = WIND_LAYERS.map((w) => w.layer).sort()
    expect(controlled).toEqual([...TOGGLEABLE_LAYERS].sort())
    expect(new Set(controlled).size).toBe(TOGGLEABLE_LAYERS.length)
  })

  it('gives no control to true wind — it is always on, never hideable', () => {
    expect(WIND_LAYERS.map((w) => w.layer)).not.toContain('arrows')
    expect(DEFAULT_WIND_LAYERS.arrows).toBe(true)
  })

  it('gives every control a human label', () => {
    for (const { label } of WIND_LAYERS) expect(label.trim().length).toBeGreaterThan(0)
  })

  it('starts default-minimal: wedge + telltales + true wind on, apparent + particles off', () => {
    expect(DEFAULT_WIND_LAYERS).toEqual({
      wedge: true,
      telltales: true,
      arrows: true,
      apparent: false,
      particles: false,
    })
  })

  it('toggleWindLayer flips exactly one layer purely (input untouched, reversible)', () => {
    const next = toggleWindLayer(DEFAULT_WIND_LAYERS, 'particles')
    expect(next.particles).toBe(true) // flipped on
    expect(next.wedge).toBe(DEFAULT_WIND_LAYERS.wedge) // others untouched
    expect(next.telltales).toBe(DEFAULT_WIND_LAYERS.telltales)
    expect(next.apparent).toBe(DEFAULT_WIND_LAYERS.apparent)
    expect(DEFAULT_WIND_LAYERS.particles).toBe(false) // input not mutated
    expect(toggleWindLayer(next, 'particles').particles).toBe(false) // flipping twice restores
  })

  it('replays stored wind-layer state onto a rebuilt windViz handle', () => {
    const calls: Array<[WindLayer, boolean]> = []
    const windViz: WindVizHandles = {
      update() {},
      setLayer(layer, on) {
        calls.push([layer, on])
      },
      isLayerOn(layer) {
        return DEFAULT_WIND_LAYERS[layer]
      },
      dispose() {},
    }
    const stored = {
      ...DEFAULT_WIND_LAYERS,
      arrows: true,
      wedge: false,
      particles: true,
    }

    applyWindLayers(windViz, stored)

    expect(calls).toEqual([
      ['wedge', false],
      ['telltales', true],
      ['arrows', true],
      ['apparent', false],
      ['particles', true],
    ])
  })
})
