import { describe, expect, it } from 'vitest'
import type { ShaderMaterial } from 'three'
import { RENDER_PARAMS } from '../../renderParams'
import { createSkyDome } from '../skyDome'
import { sunDirection } from '../atmosphereModel'

/**
 * Construction-level assertions for the sky dome. vitest has no GL context, so
 * nothing here can prove a pixel — but the dome's material, its uniforms, and
 * the derived colours it hands the rest of the render layer are all built on the
 * CPU, and those ARE the contract the scene depends on.
 *
 * The most valuable assertion is the last one: that every consumer reads the
 * same sun. A sky at one azimuth and a key light at another is the project's
 * named bug class wearing a different hat, and it presents as "the lighting
 * looks wrong" rather than as an obvious arithmetic fault.
 */

describe('createSkyDome', () => {
  it('builds a dome that renders behind everything and writes no depth', () => {
    const dome = createSkyDome()
    expect(dome.mesh.material).toBeDefined()
    const material = dome.mesh.material as ShaderMaterial
    expect(material.depthWrite).toBe(false)
    // Fogging the sky would haze the very thing the haze colour is sampled from.
    expect(material.fog).toBe(false)
    // Drawn after the opaque scene so sea and boat pixels reject the expensive
    // cloud march on the depth test.
    expect(dome.mesh.renderOrder).toBeGreaterThan(0)
    expect(dome.mesh.frustumCulled).toBe(false)
    dome.dispose()
  })

  it('agrees with the shared sun model rather than recomputing it', () => {
    const dome = createSkyDome()
    const [x, y, z] = sunDirection(
      RENDER_PARAMS.sky.sunElevationDeg,
      RENDER_PARAMS.sky.sunAzimuthDeg,
    )
    expect(dome.sun.x).toBeCloseTo(x, 9)
    expect(dome.sun.y).toBeCloseTo(y, 9)
    expect(dome.sun.z).toBeCloseTo(z, 9)
    expect(dome.sun.length()).toBeCloseTo(1, 9)
    dome.dispose()
  })

  it('hands the shader the same sun vector it reports to the lights', () => {
    const dome = createSkyDome()
    const uniforms = (dome.mesh.material as ShaderMaterial).uniforms
    const shaderSun = uniforms.uSunDir.value as { x: number; y: number; z: number }
    expect(shaderSun.x).toBeCloseTo(dome.sun.x, 9)
    expect(shaderSun.y).toBeCloseTo(dome.sun.y, 9)
    expect(shaderSun.z).toBeCloseTo(dome.sun.z, 9)
    dome.dispose()
  })

  it('derives a coherent warm-to-cool set of light colours from one sky', () => {
    const dome = createSkyDome()
    const warmth = (c: { r: number; b: number }): number => c.r / c.b

    // The key light is the direct beam, so it is warm...
    expect(dome.sunlightColor.r).toBeGreaterThan(dome.sunlightColor.b)
    // ...but NOT the warmest thing in frame: the sunward horizon looks through
    // several times more air than the beam does at the eye, so it reddens
    // further. Getting this ordering backwards is what produces the classic
    // mistake of a scene lit orange under a neutral horizon.
    expect(warmth(dome.sunHazeColor)).toBeGreaterThan(warmth(dome.sunlightColor))
    // Away from the sun, and overhead, the set runs cool.
    expect(warmth(dome.sunlightColor)).toBeGreaterThan(warmth(dome.awayHazeColor))
    expect(dome.zenithColor.b).toBeGreaterThan(dome.zenithColor.r)
    dome.dispose()
  })

  it('drifts the cloud field downwind over time, and only over time', () => {
    const dome = createSkyDome()
    const uniforms = (dome.mesh.material as ShaderMaterial).uniforms
    const offset = uniforms.uCloudOffset.value as { x: number; y: number }
    expect(offset.x).toBe(0)
    expect(offset.y).toBe(0)
    dome.update(0)
    expect(offset.x).toBe(0)
    dome.update(10)
    // Wind FROM north (the sim default) blows toward three's +Z, so the sample
    // offset must move along -z to carry the field that way.
    expect(offset.y).toBeLessThan(0)
    dome.dispose()
  })
})
