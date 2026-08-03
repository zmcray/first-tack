import { Group, Mesh } from 'three'
import {
  KEY_BISCAYNE_X,
  KEY_BISCAYNE_Z,
  LIGHTHOUSE,
  SKIRT_M,
  VIRGINIA_KEY_X,
  VIRGINIA_KEY_Z,
} from './geography'
import type { BayMaterials } from './materials'
import { createMeshwork, pushBox, pushPrism, pushRibbon, type Meshwork, type RibbonPoint } from './meshwork'
import { BAY_HUES, rangeGraded } from './palette'
import { between, mulberry32, wobble } from './random'

/**
 * The east side of the bay: Virginia Key and Key Biscayne, and the Cape Florida
 * light at the southern tip.
 *
 * These are barrier islands, and the single most important fact about them is
 * how LOW they are. From a boat mid-bay the whole of Key Biscayne is a dark
 * green band a few pixels tall — matted Australian pine and mangrove standing
 * straight out of the water — with a thread of pale beach under it and nothing
 * above it but sky. The layer this replaced modelled the same idea as tropical
 * cays: mounded sand, palms on top, everything shelving. That silhouette is the
 * Bahamas. Biscayne's is a flat line, and the flatness is the recognition cue.
 *
 * Bear Cut, the gap between the two keys, is modelled by simply running two
 * ribbons instead of one. It costs nothing and it is the only break in an
 * otherwise unrelieved two-mile line, so the eye finds it immediately.
 */

/** Structural height (m) of the mangrove/pine fringe, before its wobble. */
const CANOPY_M = 17
/** How far inland the beach runs before the canopy starts. */
const BEACH_DEPTH_M = 55

interface KeySpec {
  readonly z: readonly [number, number]
  /** World X at the north end and the south end — the keys are not straight. */
  readonly x: readonly [number, number]
  readonly seed: number
  readonly rangeM: number
}

const pushKey = (beach: Meshwork, canopy: Meshwork, spec: KeySpec): void => {
  const rand = mulberry32(spec.seed)
  const treeline = wobble(rand, 6)
  const shore = wobble(rand, 3)
  const canopyHues = rangeGraded(BAY_HUES.mangrove, spec.rangeM, 0.86)
  const beachHue = rangeGraded([BAY_HUES.beach], spec.rangeM, 1)[0]

  const stations = 56
  const beachPoints: RibbonPoint[] = []
  const canopyPoints: RibbonPoint[] = []
  for (let i = 0; i <= stations; i++) {
    const t = i / stations
    const z = spec.z[0] + (spec.z[1] - spec.z[0]) * t
    const x = spec.x[0] + (spec.x[1] - spec.x[0]) * t + 40 * shore(t)
    // Taper both ends into the water so a key ends in a point rather than in a
    // wall — the tips are the only place its plan shape is legible at all.
    const taper = Math.min(1, Math.min(t, 1 - t) / 0.09)

    beachPoints.push({
      x,
      z,
      crest: (2.5 + 0.9 * shore(t * 4)) * taper + 0.05,
      face: beachHue,
      top: beachHue,
    })
    canopyPoints.push({
      x: x + BEACH_DEPTH_M,
      z,
      crest: (CANOPY_M + 5.5 * treeline(t * 2.4) + 3 * treeline(t * 6.3)) * taper + 0.4,
      face: canopyHues[i % canopyHues.length],
      top: canopyHues[(i + 2) % canopyHues.length],
    })
  }

  // Inland is +X on this shore: the bay is to the west of the keys, so their
  // seaward face — the one the boat sees — is the -X side of each ribbon.
  pushRibbon(beach, beachPoints, { inland: [1, 0], depth: BEACH_DEPTH_M, base: SKIRT_M, backScale: 1 })
  pushRibbon(canopy, canopyPoints, { inland: [1, 0], depth: 520, base: SKIRT_M, backScale: 0.94 })

  // Australian pines standing out of the fringe.
  //
  // These are what stop the ribbon reading as a wall. At this range nothing on
  // the key is more than a degree tall, so its whole character is carried by the
  // top EDGE — and a smooth wobble reads as a bank of earth while a serrated one
  // reads as trees. Casuarina really does tower over everything else on both
  // keys (it is why the National Park Service keeps trying to remove it), so the
  // one silhouette cue available here is also the correct one.
  for (let i = 0; i < 40; i++) {
    const t = between(rand, 0.06, 0.94)
    const z = spec.z[0] + (spec.z[1] - spec.z[0]) * t
    const x = spec.x[0] + (spec.x[1] - spec.x[0]) * t + 40 * shore(t)
    pushPrism(canopy, {
      x: x + BEACH_DEPTH_M + between(rand, -18, 90),
      z,
      base: 1,
      top: CANOPY_M + between(rand, 7, 17),
      radiusBase: between(rand, 4, 8),
      radiusTop: between(rand, 1.5, 3.5),
      sides: 4,
      color: canopyHues[i % canopyHues.length],
    })
  }
}

/**
 * The Key Biscayne condominium row, standing over the treeline.
 *
 * Not decoration and not a liberty: Key Colony and the Ocean Club towers really
 * are the tallest things on the key and really are visible over it from the bay.
 * They earn their place because a fringe of mangrove seventeen metres high is
 * two pixels of dark against a bright horizon and can read as a smudge on the
 * lens; a handful of forty-metre blocks breaking that line is what tells the eye
 * there is land there at all. They sit inland of the treeline, which is also
 * true — they are on the ocean side.
 */
const pushKeyBuildings = (mesh: Meshwork, seed: number): void => {
  const rand = mulberry32(seed)
  // valueScale well under 1, not over it. At 1.05 these were brightened, and a
  // brightened box at 1.75 km sits at or above the horizon's own radiance --
  // which turned the row into nine flat WHITE BLOCKS stencilled on the skyline.
  // Backlit by a low sun, buildings are the darkest thing on that horizon line;
  // that contrast is the entire reason they read as buildings and not as gaps
  // in the treeline.
  const hues = rangeGraded(BAY_HUES.groveBuilding, 1750, 0.42)
  const [z0, z1] = KEY_BISCAYNE_Z
  const count = 9
  for (let i = 0; i < count; i++) {
    // Clustered in the northern half of the key, which is where the village and
    // the condominium strip actually are; the southern third is state park.
    const t = ((i + between(rand, 0.2, 0.8)) / count) * 0.55
    pushBox(mesh, {
      x: KEY_BISCAYNE_X[0] + (KEY_BISCAYNE_X[1] - KEY_BISCAYNE_X[0]) * t + between(rand, 190, 430),
      z: z0 + (z1 - z0) * t,
      halfWidth: between(rand, 13, 24),
      halfDepth: between(rand, 9, 15),
      base: SKIRT_M,
      // Wider height spread: nine boxes within 30-52 m read as a repeated unit.
      top: between(rand, 22, 58),
      rotY: between(rand, -0.3, 0.3),
      side: hues[i % hues.length],
    })
  }
}

/**
 * Cape Florida Lighthouse: a slim white tower with a black lantern, standing
 * clear of the treeline at the south end of Key Biscayne.
 *
 * The one object in this module built to a fixed position and a fixed size
 * rather than seeded, because it is the landmark — "the lighthouse is somewhere
 * along there" is not a landmark. The real tower is 29 m tall and about 6 m
 * across at the base; the height here is true and the diameter is exaggerated
 * roughly half again, which at this range is the difference between a
 * three-pixel white needle and a one-pixel one that vanishes into the haze the
 * first time the frame is resampled.
 */
const pushLighthouse = (mesh: Meshwork): void => {
  const [x, z] = LIGHTHOUSE
  const white = rangeGraded([BAY_HUES.lighthouseTower], 1980, 1)[0]
  const dark = rangeGraded([BAY_HUES.lighthouseLantern], 1980, 1)[0]

  pushPrism(mesh, { x, z, base: SKIRT_M, top: 25.5, radiusBase: 4.4, radiusTop: 3.1, sides: 8, color: white })
  // Gallery: a short flare under the lantern. It is what makes the tower read as
  // a lighthouse rather than as a chimney or a mast.
  pushPrism(mesh, { x, z, base: 25.5, top: 27, radiusBase: 4.6, radiusTop: 4.6, sides: 8, color: dark })
  pushPrism(mesh, { x, z, base: 27, top: 31.5, radiusBase: 3.2, radiusTop: 2.6, sides: 8, color: dark, cap: dark })

  // The keeper's cottage beside it, low and white. Two boxes, and it doubles the
  // amount of white on that headland, which is what draws the eye to the tower.
  pushBox(mesh, {
    x: x - 26,
    z: z + 14,
    halfWidth: 9,
    halfDepth: 6,
    base: SKIRT_M,
    top: 6.5,
    rotY: 0.2,
    side: white,
    roof: dark,
  })
}

export const createKeys = (materials: BayMaterials): Group => {
  const group = new Group()
  group.name = 'bay-keys'

  const beach = createMeshwork()
  const canopy = createMeshwork()
  const landmark = createMeshwork()
  const buildings = createMeshwork()

  pushKey(beach, canopy, {
    z: VIRGINIA_KEY_Z,
    x: [VIRGINIA_KEY_X, VIRGINIA_KEY_X - 30],
    seed: 0x7a1d4,
    rangeM: 1950,
  })
  pushKey(beach, canopy, {
    z: KEY_BISCAYNE_Z,
    x: KEY_BISCAYNE_X,
    seed: 0x3e9b2,
    rangeM: 1650,
  })
  pushKeyBuildings(buildings, 0x6c2f8)
  pushLighthouse(landmark)

  const beachMesh = new Mesh(beach.build(), materials.land)
  beachMesh.name = 'keys-beach'
  const canopyMesh = new Mesh(canopy.build(), materials.land)
  canopyMesh.name = 'keys-canopy'
  const lightMesh = new Mesh(landmark.build(), materials.mass)
  lightMesh.name = 'cape-florida-light'
  const buildingMesh = new Mesh(buildings.build(), materials.mass)
  buildingMesh.name = 'keys-buildings'

  // Beach last of the two ribbons in the list, but they never overlap in depth:
  // the beach line stands seaward of the canopy by BEACH_DEPTH_M, so there is no
  // coplanar pair to z-fight even though both start at the same skirt depth.
  group.add(canopyMesh, beachMesh, buildingMesh, lightMesh)
  return group
}
