import { afterEach, describe, expect, it } from 'vitest'
import { ShaderChunk } from 'three'
import { applyAerialPerspective, resetAerialPerspective } from '../aerialPerspective'

/**
 * The directional-haze patch rewrites three's fog chunks for the whole process,
 * which makes it the one piece of this layer that can break materials it has
 * never heard of. These tests pin the contract that keeps that safe: the varying
 * it introduces is declared in every chunk that uses it, the patch is
 * idempotent, and it can be fully undone.
 *
 * They cannot compile GLSL (vitest is headless), so they assert on the source
 * text. That is deliberately shallow, but it catches the failure that actually
 * happens in practice — a varying written in the vertex chunk and never declared
 * in the fragment one, which is a link error at first paint, on every material.
 */

afterEach(() => {
  resetAerialPerspective()
})

describe('applyAerialPerspective', () => {
  it('declares the world-direction varying in both the vertex and fragment pars', () => {
    applyAerialPerspective()
    expect(ShaderChunk.fog_pars_vertex).toContain('varying vec3 vFogWorldDir')
    expect(ShaderChunk.fog_pars_fragment).toContain('varying vec3 vFogWorldDir')
    expect(ShaderChunk.fog_vertex).toContain('vFogWorldDir')
    expect(ShaderChunk.fog_fragment).toContain('aerialHaze')
  })

  it('keeps three’s own fog varying so unpatched call sites still link', () => {
    applyAerialPerspective()
    expect(ShaderChunk.fog_pars_vertex).toContain('varying float vFogDepth')
    expect(ShaderChunk.fog_vertex).toContain('vFogDepth = - mvPosition.z')
  })

  it('derives the two haze colours from the sky, warm toward the sun', () => {
    const { towardSun, awayFromSun } = applyAerialPerspective()
    // The sunward horizon must be both brighter and relatively warmer, because
    // that difference IS the effect — a haze that averaged the two would be the
    // flat grey fog this module exists to replace.
    expect(towardSun.r + towardSun.g + towardSun.b).toBeGreaterThan(
      awayFromSun.r + awayFromSun.g + awayFromSun.b,
    )
    expect(towardSun.r / towardSun.b).toBeGreaterThan(awayFromSun.r / awayFromSun.b)
  })

  it('is idempotent: a second call does not nest the patch', () => {
    applyAerialPerspective()
    const once = ShaderChunk.fog_fragment
    applyAerialPerspective()
    expect(ShaderChunk.fog_fragment).toBe(once)
    // The declaration must appear exactly once, or the shader will not compile.
    const declarations = (ShaderChunk.fog_pars_fragment.match(/varying vec3 vFogWorldDir/g) ?? [])
      .length
    expect(declarations).toBe(1)
  })

  it('restores three’s stock chunks on reset', () => {
    const stockVertex = ShaderChunk.fog_vertex
    applyAerialPerspective()
    expect(ShaderChunk.fog_vertex).not.toBe(stockVertex)
    resetAerialPerspective()
    expect(ShaderChunk.fog_vertex).toBe(stockVertex)
  })
})
