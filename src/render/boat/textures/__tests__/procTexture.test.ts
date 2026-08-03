import type { DataTexture } from 'three'
import { describe, expect, it } from 'vitest'
import { buildTexture, fbm, hash2, heightToNormal, tileableNoise2, valueNoise2 } from '../procTexture'
import { buildGelcoatNormal, buildWaterlineRoughness } from '../gelcoat'
import { buildSailclothMaps } from '../sailcloth'
import { buildSparWood, buildTeakDeck, buildVarnishedMahogany } from '../wood'

/**
 * No WebGL in this test environment (jsdom/node) -- these assert the buffers
 * DataTexture is built from, never anything that requires a renderer.
 */

const bytes = (tex: DataTexture): Uint8Array => tex.image.data as Uint8Array

describe('buildTexture', () => {
  it('allocates the requested dimensions with a full RGBA buffer', () => {
    const width = 17
    const height = 9
    let calledWidth = -1
    let calledHeight = -1
    const tex = buildTexture({ width, height }, (data, w, h) => {
      calledWidth = w
      calledHeight = h
      data.fill(200)
    })

    expect(tex.image.width).toBe(width)
    expect(tex.image.height).toBe(height)
    expect(calledWidth).toBe(width)
    expect(calledHeight).toBe(height)
    expect(bytes(tex).length).toBe(width * height * 4)
    expect(bytes(tex).every((b) => b === 200)).toBe(true)
  })
})

describe('noise toolkit', () => {
  it('hash2 stays in [0,1) across a spread of inputs and seeds', () => {
    for (let seed = 0; seed < 5; seed++) {
      for (let x = -50; x < 50; x += 7) {
        for (let y = -50; y < 50; y += 11) {
          const v = hash2(x, y, seed)
          expect(v).toBeGreaterThanOrEqual(0)
          expect(v).toBeLessThan(1)
        }
      }
    }
  })

  it('valueNoise2 stays in [0,1]', () => {
    for (let i = 0; i < 200; i++) {
      const x = (i - 100) * 0.37
      const y = (i - 50) * 0.53
      const v = valueNoise2(x, y, 3)
      expect(v).toBeGreaterThanOrEqual(0)
      expect(v).toBeLessThanOrEqual(1)
      expect(Number.isFinite(v)).toBe(true)
    }
  })

  it('tileableNoise2 wraps exactly at the period boundary', () => {
    const periodX = 8
    const periodY = 5
    for (let seed = 0; seed < 3; seed++) {
      for (let y = 0; y < periodY * 2; y += 0.31) {
        const atZero = tileableNoise2(0, y, periodX, periodY, seed)
        const atPeriod = tileableNoise2(periodX, y, periodX, periodY, seed)
        expect(atPeriod).toBeCloseTo(atZero, 10)
      }
      for (let x = 0; x < periodX * 2; x += 0.29) {
        const atZero = tileableNoise2(x, 0, periodX, periodY, seed)
        const atPeriod = tileableNoise2(x, periodY, periodX, periodY, seed)
        expect(atPeriod).toBeCloseTo(atZero, 10)
      }
    }
  })

  it('tileableNoise2 stays in [0,1]', () => {
    for (let i = 0; i < 300; i++) {
      const v = tileableNoise2(i * 0.13, i * 0.19, 6, 6, 42)
      expect(v).toBeGreaterThanOrEqual(0)
      expect(v).toBeLessThanOrEqual(1)
    }
  })

  it('fbm stays in [0,1] and is deterministic for the same inputs', () => {
    for (let i = 0; i < 100; i++) {
      const x = i * 0.21
      const y = i * 0.17
      const v = fbm(x, y, 6, 6, 4, 99)
      expect(v).toBeGreaterThanOrEqual(0)
      expect(v).toBeLessThanOrEqual(1)
      expect(fbm(x, y, 6, 6, 4, 99)).toBe(v)
    }
  })
})

describe('heightToNormal', () => {
  it('flat height field decodes to a straight-up normal, alpha untouched', () => {
    const w = 6
    const h = 6
    const height = new Float32Array(w * h) // all zero
    const out = new Uint8Array(w * h * 4)
    // Pre-fill alpha with a recognizable pattern; heightToNormal must not touch it.
    for (let i = 0; i < w * h; i++) out[i * 4 + 3] = (i * 17) % 256

    const before = out.slice()
    heightToNormal(height, w, h, 5, out)

    for (let i = 0; i < w * h; i++) {
      expect(out[i * 4]).toBe(128) // nx ~ 0 -> 0.5*255 rounds to 128
      expect(out[i * 4 + 1]).toBe(128)
      expect(out[i * 4 + 2]).toBe(255) // nz ~ 1
      expect(out[i * 4 + 3]).toBe(before[i * 4 + 3])
    }
  })

  it('produces unit-length-ish normals for a sloped, wrapping-safe field', () => {
    const w = 32
    const h = 32
    const height = new Float32Array(w * h)
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        // A single-period sine in both axes -- height at x=0 equals height at
        // x=w, so wrapped central differences stay smooth across the seam.
        height[y * w + x] = Math.sin((2 * Math.PI * x) / w) * Math.cos((2 * Math.PI * y) / h)
      }
    }
    const out = new Uint8Array(w * h * 4)
    heightToNormal(height, w, h, 2, out)

    for (let i = 0; i < w * h; i++) {
      const nx = out[i * 4] / 255 - 0.5
      const ny = out[i * 4 + 1] / 255 - 0.5
      const nz = out[i * 4 + 2] / 255 - 0.5
      const len = 2 * Math.hypot(nx, ny, nz)
      expect(len).toBeGreaterThan(0.9)
      expect(len).toBeLessThan(1.1)
    }
  })
})

describe('buildSailclothMaps', () => {
  it('builds default-size maps', () => {
    const maps = buildSailclothMaps()
    expect(maps.albedo.image.width).toBe(1024)
    expect(maps.albedo.image.height).toBe(2048)
    expect(maps.normal.image.width).toBe(1024)
    expect(maps.normal.image.height).toBe(2048)
  })

  it('is deterministic and returns full RGBA buffers at a custom size', () => {
    const opts = { width: 48, height: 96 }
    const a = buildSailclothMaps(opts)
    const b = buildSailclothMaps(opts)

    expect(bytes(a.albedo).length).toBe(opts.width * opts.height * 4)
    expect(bytes(a.normal).length).toBe(opts.width * opts.height * 4)
    expect(bytes(a.albedo)).toEqual(bytes(b.albedo))
    expect(bytes(a.normal)).toEqual(bytes(b.normal))
  })

  it('darkens transmission alpha under the corner patches versus open cloth', () => {
    const opts = { width: 128, height: 256 }
    const maps = buildSailclothMaps(opts)
    const data = bytes(maps.normal)

    const alphaAt = (u: number, v: number): number => {
      const x = Math.min(opts.width - 1, Math.floor(u * opts.width))
      const y = Math.min(opts.height - 1, Math.floor(v * opts.height))
      return data[(y * opts.width + x) * 4 + 3]
    }

    // Dead center of the tack reinforcement patch (u=0, v=0) vs. mid-panel
    // open cloth well clear of any seam/batten/patch/tape feature.
    const patchAlpha = alphaAt(0.001, 0.001)
    const openAlpha = alphaAt(0.5, 0.5)

    expect(patchAlpha).toBeLessThan(openAlpha)
    expect(openAlpha).toBeGreaterThan(200)
  })
})

describe('wood generators', () => {
  it('buildVarnishedMahogany is deterministic at the requested size', () => {
    const opts = { width: 40, height: 40, plankCount: 5 }
    const a = buildVarnishedMahogany(opts)
    const b = buildVarnishedMahogany(opts)
    expect(a.albedo.image.width).toBe(40)
    expect(a.albedo.image.height).toBe(40)
    expect(bytes(a.albedo)).toEqual(bytes(b.albedo))
    expect(bytes(a.normal)).toEqual(bytes(b.normal))
  })

  it('buildTeakDeck is deterministic and darkens the caulk seams', () => {
    const opts = { width: 40, height: 88, plankWidthPx: 22 }
    const a = buildTeakDeck(opts)
    const b = buildTeakDeck(opts)
    expect(bytes(a.albedo)).toEqual(bytes(b.albedo))

    const data = bytes(a.albedo)
    let sawDarkCaulk = false
    let sawPlank = false
    for (let y = 0; y < opts.height; y++) {
      const i = (y * opts.width + 5) * 4
      const lum = data[i] + data[i + 1] + data[i + 2]
      if (lum < 60) sawDarkCaulk = true
      if (lum > 300) sawPlank = true
    }
    expect(sawDarkCaulk).toBe(true)
    expect(sawPlank).toBe(true)
  })

  it('buildSparWood is deterministic at the requested size', () => {
    const opts = { width: 32, height: 64 }
    const a = buildSparWood(opts)
    const b = buildSparWood(opts)
    expect(a.albedo.image.width).toBe(32)
    expect(a.normal.image.height).toBe(64)
    expect(bytes(a.albedo)).toEqual(bytes(b.albedo))
    expect(bytes(a.normal)).toEqual(bytes(b.normal))
  })
})

describe('gelcoat generators', () => {
  it('buildGelcoatNormal is deterministic and full RGBA at the requested size', () => {
    const opts = { width: 48, height: 48 }
    const a = buildGelcoatNormal(opts)
    const b = buildGelcoatNormal(opts)
    expect(bytes(a).length).toBe(opts.width * opts.height * 4)
    expect(bytes(a)).toEqual(bytes(b))
  })

  it('buildWaterlineRoughness ramps from near-mirror at the waterline to dry gelcoat above it', () => {
    const opts = { width: 48, height: 96 }
    const tex = buildWaterlineRoughness(opts)
    const data = bytes(tex)

    const roughnessAt = (v: number): number => {
      const y = Math.min(opts.height - 1, Math.floor(v * opts.height))
      const x = Math.floor(opts.width / 2)
      return data[(y * opts.width + x) * 4 + 1] / 255 // G channel
    }

    expect(roughnessAt(0.02)).toBeLessThan(0.12)
    expect(roughnessAt(0.9)).toBeGreaterThan(0.25)
  })
})
