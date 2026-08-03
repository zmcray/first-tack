import { RepeatWrapping } from 'three'
import type { DataTexture } from 'three'
import { buildGelcoatNormal, buildWaterlineRoughness } from './gelcoat'
import { buildSparWood, buildTeakDeck, buildVarnishedMahogany } from './wood'

/**
 * One shared set of procedural maps for the whole boat.
 *
 * Generating them is expensive — the full set is a few hundred milliseconds and
 * tens of megabytes of typed array — and the boat asks for the same wood, teak
 * and gelcoat from a dozen different material factories. Building them per
 * factory call meant a single `createProceduralSloop()` regenerated the teak
 * deck five times over and the mahogany six.
 *
 * Materials stay per-instance (so a mesh can be tuned and disposed on its own);
 * only the pixels are shared. They are built lazily on first use so importing
 * this module costs nothing, and `disposeSharedBoatTextures` exists for the
 * StrictMode remount path.
 */

export interface WoodMaps {
  readonly albedo: DataTexture
  readonly normal: DataTexture
}

interface SharedMaps {
  readonly mahogany: WoodMaps
  readonly teak: WoodMaps
  readonly spar: WoodMaps
  readonly gelcoatNormal: DataTexture
  readonly waterlineRoughness: DataTexture
}

let cache: SharedMaps | null = null

const tile = (maps: WoodMaps): WoodMaps => {
  for (const t of [maps.albedo, maps.normal]) {
    t.wrapS = RepeatWrapping
    t.wrapT = RepeatWrapping
  }
  return maps
}

export const sharedBoatTextures = (): SharedMaps => {
  if (cache) return cache
  const gelcoatNormal = buildGelcoatNormal()
  gelcoatNormal.wrapS = RepeatWrapping
  gelcoatNormal.wrapT = RepeatWrapping
  cache = {
    mahogany: tile(buildVarnishedMahogany({ plankCount: 5 })),
    teak: tile(buildTeakDeck()),
    spar: tile(buildSparWood()),
    gelcoatNormal,
    // Deliberately NOT re-wrapped: the waterline ramp is a one-shot gradient
    // from the boot to the sheer and must clamp, not tile, or the wet band
    // repeats up the topsides.
    waterlineRoughness: buildWaterlineRoughness(),
  }
  return cache
}

export const disposeSharedBoatTextures = (): void => {
  if (!cache) return
  for (const w of [cache.mahogany, cache.teak, cache.spar]) {
    w.albedo.dispose()
    w.normal.dispose()
  }
  cache.gelcoatNormal.dispose()
  cache.waterlineRoughness.dispose()
  cache = null
}
