import { Group } from 'three'
import { createCauseway } from './causeway'
import { createKeys } from './keys'
import { createMainland } from './mainland'
import { createBayMaterials, type BayMaterials } from './materials'
import { createStiltsville } from './stiltsville'

/**
 * Biscayne Bay, Miami — the water between Coconut Grove and Key Biscayne, which
 * is the setting the boat sails in.
 *
 * This replaces a ring of generic palm-fringed sand cays. The cays were fine
 * scenery and no place at all; the bay is one of the best-known sailing venues
 * in the world, and a sailor who has sailed it should be able to tell from a
 * single frame where they are. What does that is not detail — nothing here is
 * more than a few hundred triangles — it is four specific things in their
 * correct bearings from each other:
 *
 *   west      Miami's towers: Brickell dense and near, downtown taller and
 *             hazier behind it, the line dropping into Coconut Grove's green
 *   east      Key Biscayne and Virginia Key, flat, dark, a thread of beach
 *   south-east Cape Florida Lighthouse on the key's southern tip
 *   south     Stiltsville, houses standing on pilings out on the flats
 *   north     the Rickenbacker Causeway closing the basin
 *
 * `geography.ts` holds the map and explains the one liberty taken with it (the
 * ranges are compressed to fit inside the haze). `palette.ts` holds the grading
 * that keeps all of it sitting in the distance rather than pasted on top of it.
 *
 * Everything is procedural and deterministically seeded — no asset files, no
 * textures — and merged down to nine meshes for the whole bay, so the scenery
 * costs about as much as one more piece of the boat.
 *
 * ORDERING: `scene.ts` must call this AFTER `createSky()`, which patches three's
 * fog chunks. See `materials.ts`.
 */

/**
 * Returns a plain Group with no disposer of its own: every geometry here hangs
 * off a Mesh and every material is reachable from one, so `scene.ts`'s teardown
 * traverse already frees all of it. (The four materials are shared across nine
 * meshes, so that traverse disposes each of them more than once — which three
 * treats as a no-op.) There is deliberately nothing to leak that a Mesh walk
 * cannot see: no render targets, no Points, no textures.
 */
export const createBay = (): Group => {
  const materials: BayMaterials = createBayMaterials()
  const group = new Group()
  group.name = 'bay'
  group.add(
    createMainland(materials),
    createKeys(materials),
    createStiltsville(materials),
    createCauseway(materials),
  )
  return group
}
