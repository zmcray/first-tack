import { Mesh } from 'three'
import { SKIRT_M, STILTSVILLE_ANCHOR } from './geography'
import type { BayMaterials } from './materials'
import { createMeshwork, pushBox, pushPrism, type Meshwork } from './meshwork'
import { BAY_HUES, rangeGraded } from './palette'
import { between, mulberry32 } from './random'

/**
 * Stiltsville: the surviving wooden houses standing on pilings out on the flats
 * south of Key Biscayne.
 *
 * Nowhere else looks like this, which is the entire argument for spending
 * geometry on seven small buildings that occupy about a hundred pixels between
 * them. A boat, a beach, a palm and a skyline could be anywhere; a house
 * standing in open water two miles from land could only be Biscayne Bay.
 *
 * The identifying feature is not the houses, it is the GAP — the strip of bright
 * water visible underneath each one, which says the thing is standing in the sea
 * rather than on an island. That gap is a metre or two of subtended angle at
 * this range, so the deck height here is at the generous end of the real range
 * and the pilings are drawn individually rather than as one skirt, because a
 * solid skirt closes the gap and the whole read collapses into "small island".
 */

/** Deck height above the water (m). Real decks sit 3–4 m up; see above. */
const DECK_M = 5.2
const PILINGS_PER_SIDE = 3

interface HouseSpec {
  readonly x: number
  readonly z: number
  readonly halfWidth: number
  readonly halfDepth: number
  readonly rotY: number
}

const pushHouse = (mesh: Meshwork, spec: HouseSpec, rand: () => number, range: number): void => {
  const [wall, roof, piling] = rangeGraded(
    [BAY_HUES.stiltHouse, BAY_HUES.stiltRoof, BAY_HUES.stiltPiling],
    range,
    0.95,
  )
  const { x, z, halfWidth, halfDepth, rotY } = spec
  const cos = Math.cos(rotY)
  const sin = Math.sin(rotY)

  for (let i = 0; i < PILINGS_PER_SIDE; i++) {
    for (const sideZ of [-1, 1]) {
      const lx = (-1 + (2 * i) / (PILINGS_PER_SIDE - 1)) * (halfWidth - 1.2)
      const lz = sideZ * (halfDepth - 1)
      pushPrism(mesh, {
        x: x + lx * cos + lz * sin,
        z: z - lx * sin + lz * cos,
        base: SKIRT_M,
        top: DECK_M,
        radiusBase: 0.55,
        radiusTop: 0.5,
        sides: 4,
        color: piling,
      })
    }
  }

  // Deck, then the house on it, then a shallow hipped roof. Three boxes; the
  // silhouette that matters is house-over-air, and it is already complete after
  // the first two.
  pushBox(mesh, {
    x,
    z,
    halfWidth: halfWidth + 1.4,
    halfDepth: halfDepth + 1.4,
    base: DECK_M - 0.5,
    top: DECK_M,
    rotY,
    side: piling,
    roof: wall,
  })
  const eaves = DECK_M + between(rand, 4.2, 5.6)
  pushBox(mesh, { x, z, halfWidth, halfDepth, base: DECK_M, top: eaves, rotY, side: wall, roof })
  pushBox(mesh, {
    x,
    z,
    halfWidth: halfWidth * 0.55,
    halfDepth: halfDepth * 0.55,
    base: eaves,
    top: eaves + between(rand, 1.2, 2),
    rotY,
    side: roof,
    roof,
  })
}

export const createStiltsville = (materials: BayMaterials): Mesh => {
  const mesh = createMeshwork()
  const rand = mulberry32(0x5711d)
  const [ax, az] = STILTSVILLE_ANCHOR

  // Strung out along the edge of the flats rather than clustered, which is how
  // they actually sit — each one on its own patch of hard bottom.
  const houses = 7
  for (let i = 0; i < houses; i++) {
    const t = i / (houses - 1)
    const x = ax + t * 520 + between(rand, -70, 70)
    const z = az + t * 300 + between(rand, -90, 90)
    pushHouse(
      mesh,
      {
        x,
        z,
        halfWidth: between(rand, 8.5, 12),
        halfDepth: between(rand, 7, 10),
        rotY: between(rand, -0.6, 0.6),
      },
      rand,
      Math.hypot(x, z),
    )
  }

  const built = new Mesh(mesh.build(), materials.mass)
  built.name = 'stiltsville'
  return built
}
