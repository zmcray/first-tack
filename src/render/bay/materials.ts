import { DoubleSide, MeshBasicMaterial, MeshStandardMaterial } from 'three'

/**
 * The four materials the whole bay is drawn with.
 *
 * `fog: true` is set explicitly on every one of them even though it is three's
 * default, because it is the single most important property in this module and
 * a silent default is not a decision anyone can review. `atmosphere/
 * aerialPerspective.ts` replaces three's fog chunks globally with a directional
 * haze evaluated from the scattering integral; opting any of these out — which
 * is the tempting thing to do to a "background" layer, to keep it crisp — is
 * exactly how the scenery ends up as the sharpest thing on screen at three
 * kilometres. There is a unit test on this.
 *
 * These are compiled inside `createBay()`, which `scene.ts` calls after
 * `createSky()`. That order is not cosmetic: a material compiled before the fog
 * chunks are patched keeps three's stock flat single-colour fog, and a skyline
 * hazed toward one grey while the sea beside it hazes toward the sky's real
 * horizon colour meets that sea along a visible line.
 */

export interface BayMaterials {
  /** Coastlines, canopy, causeway: matte, two-sided, vertex-coloured. */
  readonly land: MeshStandardMaterial
  /** Building mass. Same story, but single-sided — the winding is authored. */
  readonly mass: MeshStandardMaterial
  /**
   * Curtain-wall glass. Smooth and metallic so its brightness comes from the
   * baked sky environment map rather than from its albedo: that is what makes
   * the west faces of the towers catch fire when the sun is behind them, and it
   * follows the sun wherever the sun is staged, with nothing hard-coded here.
   */
  readonly glass: MeshStandardMaterial
  /**
   * Windows coming up at dusk. Unlit (the light IS the surface) but still
   * fogged, so a lit window two and a half kilometres out is a hint rather than
   * a lamp.
   */
  readonly lights: MeshBasicMaterial
  dispose(): void
}

export const createBayMaterials = (): BayMaterials => {
  const land = new MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.97,
    metalness: 0,
    flatShading: true,
    fog: true,
    // Two-sided because a coastline ribbon is authored from a polyline whose
    // handedness flips wherever the shore bends back on itself; culling would
    // punch holes in the mangrove line at exactly those bends.
    side: DoubleSide,
  })

  const mass = new MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.88,
    metalness: 0.02,
    flatShading: true,
    fog: true,
  })

  const glass = new MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.19,
    metalness: 0.78,
    flatShading: true,
    fog: true,
  })

  const lights = new MeshBasicMaterial({ vertexColors: true, fog: true })

  return {
    land,
    mass,
    glass,
    lights,
    dispose() {
      land.dispose()
      mass.dispose()
      glass.dispose()
      lights.dispose()
    },
  }
}
