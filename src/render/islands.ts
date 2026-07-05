import { ConeGeometry, CylinderGeometry, DoubleSide, Group, Mesh, MeshStandardMaterial, PlaneGeometry } from 'three'

/**
 * Fixed scenery islands: low, palm-topped cays scattered around the free-sail
 * water. Like the buoys they are WORLD-anchored landmarks — never parented to
 * the boat — so they give the helm a sense of direction: turn the boat and the
 * islands wheel past; hold a course and one sits steady off the bow. Placement
 * is a hand-tuned ring 250–1400 m out, far enough that the (collisionless) hull
 * realistically never reaches one during normal sailing, near enough to sit
 * inside the warm horizon haze (fog density 0.00048 ≈ readable to ~2 km).
 *
 * Everything is faceted low-poly (flatShading) in DESIGN.md palette tones so
 * the cays read as painted scenery in the golden-hour light, not photo props.
 * All geometry is Mesh-based, so the scene dispose() traverse frees it.
 */

/** Deterministic per-island PRNG (mulberry32) so every mount builds the same
 *  archipelago — scenery must not shuffle on a context-restore rebuild. */
const mulberry32 = (seed: number): (() => number) => {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

const SAND = 0xdcc69a
const VEGETATION = 0x4f7a52
const FROND = 0x3f8a4f
const TRUNK = 0x8a6a42

interface IslandSpec {
  /** World position of the island center (m; y is always 0). */
  readonly x: number
  readonly z: number
  /** Beach radius at the waterline (m). */
  readonly radius: number
  /** PRNG seed for palm placement + facet jitter. */
  readonly seed: number
  /** Palm count (0 for a bare sandbar). */
  readonly palms: number
}

/** Hand-placed ring around the start area (boat spawns near the origin heading
 *  east). Nothing dead-ahead-close on the seeded beam reach — the near cays sit
 *  off to the sides so the opening hero shot keeps its clean horizon. */
const ISLAND_SPECS: readonly IslandSpec[] = [
  { x: 420, z: -260, radius: 60, seed: 11, palms: 5 },
  { x: -380, z: -420, radius: 90, seed: 23, palms: 7 },
  { x: 150, z: 520, radius: 40, seed: 37, palms: 4 },
  { x: -650, z: 240, radius: 120, seed: 41, palms: 8 },
  { x: 900, z: 300, radius: 150, seed: 53, palms: 9 },
  { x: -260, z: 260, radius: 26, seed: 67, palms: 3 },
  { x: 700, z: -800, radius: 110, seed: 71, palms: 6 },
  { x: -1100, z: -700, radius: 170, seed: 83, palms: 10 },
]

/** One stylized palm: a tilted tapered trunk with a crown of drooping fronds. */
const makePalm = (rand: () => number, trunkMat: MeshStandardMaterial, frondMat: MeshStandardMaterial): Group => {
  const palm = new Group()
  const height = 7 + rand() * 4
  const lean = 0.08 + rand() * 0.14 // radians off vertical — palms never grow straight

  const trunk = new Mesh(new CylinderGeometry(0.14, 0.3, height, 6), trunkMat)
  trunk.position.y = height / 2
  palm.add(trunk)

  // Crown: fronds are simple elongated planes, drooping from the trunk top.
  const fronds = 6 + Math.floor(rand() * 3)
  const crown = new Group()
  crown.position.y = height
  for (let i = 0; i < fronds; i++) {
    const frond = new Mesh(new PlaneGeometry(0.9, 4.2), frondMat)
    frond.position.y = 0.2
    // Pivot each frond outward and droop it over the tip.
    frond.rotation.y = (i / fronds) * Math.PI * 2 + rand() * 0.5
    frond.rotation.x = -(Math.PI / 2) + 0.9 + rand() * 0.35 // hang outward + down
    frond.translateY(1.6) // slide along its own drooped axis, away from the trunk
    crown.add(frond)
  }
  palm.add(crown)

  palm.rotation.z = lean
  palm.rotation.y = rand() * Math.PI * 2
  return palm
}

const makeIsland = (
  spec: IslandSpec,
  mats: { sand: MeshStandardMaterial; veg: MeshStandardMaterial; trunk: MeshStandardMaterial; frond: MeshStandardMaterial },
): Group => {
  const island = new Group()
  island.name = `island-${spec.seed}`
  const rand = mulberry32(spec.seed)

  // Beach: a wide, low faceted cone rising gently out of the water. The base
  // sits a touch below the waterline so waves lap a sand rim, not a seam.
  const beachHeight = spec.radius * 0.09
  const beach = new Mesh(new ConeGeometry(spec.radius, beachHeight, 9 + Math.floor(rand() * 4)), mats.sand)
  beach.position.y = beachHeight / 2 - 0.6
  island.add(beach)

  // Vegetation mound: a steeper green cone inset on the sand.
  const vegRadius = spec.radius * (0.45 + rand() * 0.15)
  const vegHeight = vegRadius * (0.28 + rand() * 0.15)
  const veg = new Mesh(new ConeGeometry(vegRadius, vegHeight, 8 + Math.floor(rand() * 3)), mats.veg)
  veg.position.y = beachHeight - 0.6 + vegHeight / 2
  island.add(veg)

  // Palms scattered on the sand ring between the vegetation and the beach edge.
  for (let i = 0; i < spec.palms; i++) {
    const palm = makePalm(rand, mats.trunk, mats.frond)
    const angle = rand() * Math.PI * 2
    const r = vegRadius + (spec.radius * 0.85 - vegRadius) * rand()
    palm.position.set(Math.cos(angle) * r, beachHeight * (1 - r / spec.radius) - 0.2, Math.sin(angle) * r)
    island.add(palm)
  }

  island.position.set(spec.x, 0, spec.z)
  return island
}

export const createIslands = (): Group => {
  const group = new Group()
  group.name = 'islands'
  // Shared materials across all islands: one of each, freed once by dispose().
  const mats = {
    sand: new MeshStandardMaterial({ color: SAND, roughness: 0.95, flatShading: true }),
    veg: new MeshStandardMaterial({ color: VEGETATION, roughness: 0.9, flatShading: true }),
    trunk: new MeshStandardMaterial({ color: TRUNK, roughness: 0.85, flatShading: true }),
    frond: new MeshStandardMaterial({ color: FROND, roughness: 0.8, side: DoubleSide }),
  }
  for (const spec of ISLAND_SPECS) group.add(makeIsland(spec, mats))
  return group
}
