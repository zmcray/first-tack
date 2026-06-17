import { describe, expect, it } from 'vitest'
import { DEFAULT_WIND_LAYERS, type WindLayer } from '../../render/windViz'
import { toggleWindLayer, WIND_LAYERS } from '../windToggles'

const ALL_LAYERS: WindLayer[] = ['wedge', 'arrows', 'apparent', 'telltales', 'particles']

describe('wind toggle panel wiring', () => {
  it('exposes exactly one control per wind layer (no missing, no extra, no dupes)', () => {
    const controlled = WIND_LAYERS.map((w) => w.layer).sort()
    expect(controlled).toEqual([...ALL_LAYERS].sort())
    expect(new Set(controlled).size).toBe(ALL_LAYERS.length)
  })

  it('gives every control a human label', () => {
    for (const { label } of WIND_LAYERS) expect(label.trim().length).toBeGreaterThan(0)
  })

  it('starts default-minimal: wedge + telltales on, arrows + apparent + particles off', () => {
    expect(DEFAULT_WIND_LAYERS).toEqual({
      wedge: true,
      telltales: true,
      arrows: false,
      apparent: false,
      particles: false,
    })
  })

  it('toggleWindLayer flips exactly one layer purely (input untouched, reversible)', () => {
    const next = toggleWindLayer(DEFAULT_WIND_LAYERS, 'arrows')
    expect(next.arrows).toBe(true) // flipped on
    expect(next.wedge).toBe(DEFAULT_WIND_LAYERS.wedge) // others untouched
    expect(next.telltales).toBe(DEFAULT_WIND_LAYERS.telltales)
    expect(next.particles).toBe(DEFAULT_WIND_LAYERS.particles)
    expect(DEFAULT_WIND_LAYERS.arrows).toBe(false) // input not mutated
    expect(toggleWindLayer(next, 'arrows').arrows).toBe(false) // flipping twice restores
  })
})
