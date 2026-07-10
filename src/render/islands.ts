import {
  BufferAttribute,
  BufferGeometry,
  CylinderGeometry,
  DoubleSide,
  Group,
  Mesh,
  MeshStandardMaterial,
  Raycaster,
  Vector3,
} from 'three'
import { lerp } from './interpolate'

/**
 * Deterministic, world-anchored cays. Their irregular shorelines and layered
 * terrain give the helm stable natural landmarks without introducing collision
 * state into the headless simulator. Geometry stays deliberately low-poly, but
 * no longer reads as stacked cones: sand shelves into a wet tidal rim, the
 * planted interior follows the same organic outline, and each palm crown is a
 * single curved mesh rather than 6-8 separate plane draw calls.
 */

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
const WET_SAND = 0xb79e73
const VEGETATION = 0x4f7a52
const FROND = 0x3f8a4f
const TRUNK = 0x8a6a42
const RADIAL_SEGMENTS = 28

interface IslandSpec {
  readonly x: number
  readonly z: number
  readonly radius: number
  readonly seed: number
  readonly palms: number
}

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

interface TerrainProfile {
  readonly outline: readonly number[]
  readonly beachHeight: number
  readonly vegetationScale: number
  readonly vegetationHeight: number
}

/** A smooth multi-frequency outline with a small seeded irregular component. */
const createOutline = (rand: () => number): number[] => {
  const phaseA = rand() * Math.PI * 2
  const phaseB = rand() * Math.PI * 2
  return Array.from({ length: RADIAL_SEGMENTS }, (_, i) => {
    const angle = (i / RADIAL_SEGMENTS) * Math.PI * 2
    return 1 + 0.1 * Math.sin(3 * angle + phaseA) + 0.055 * Math.sin(7 * angle + phaseB) + (rand() - 0.5) * 0.045
  })
}

const outlineAt = (outline: readonly number[], angle: number): number => {
  const turn = ((angle / (Math.PI * 2)) % 1 + 1) % 1
  const index = turn * outline.length
  const lo = Math.floor(index) % outline.length
  const hi = (lo + 1) % outline.length
  const t = index - Math.floor(index)
  return lerp(outline[lo], outline[hi], t)
}

interface SurfaceRing {
  readonly scale: number
  readonly height: number
}

/** Build a filled radial surface with shared vertices and fair facet normals. */
const radialSurface = (
  radius: number,
  outline: readonly number[],
  centerHeight: number,
  rings: readonly SurfaceRing[],
): BufferGeometry => {
  const positions: number[] = [0, centerHeight, 0]
  for (const ring of rings) {
    for (let i = 0; i < RADIAL_SEGMENTS; i++) {
      const angle = (i / RADIAL_SEGMENTS) * Math.PI * 2
      const r = radius * ring.scale * outline[i]
      positions.push(Math.cos(angle) * r, ring.height, Math.sin(angle) * r)
    }
  }

  const indices: number[] = []
  for (let i = 0; i < RADIAL_SEGMENTS; i++) {
    indices.push(0, 1 + ((i + 1) % RADIAL_SEGMENTS), 1 + i)
  }
  for (let ring = 0; ring < rings.length - 1; ring++) {
    const inner = 1 + ring * RADIAL_SEGMENTS
    const outer = inner + RADIAL_SEGMENTS
    for (let i = 0; i < RADIAL_SEGMENTS; i++) {
      const next = (i + 1) % RADIAL_SEGMENTS
      indices.push(inner + i, inner + next, outer + i, inner + next, outer + next, outer + i)
    }
  }

  const geometry = new BufferGeometry()
  geometry.setAttribute('position', new BufferAttribute(new Float32Array(positions), 3))
  geometry.setIndex(indices)
  geometry.computeVertexNormals()
  geometry.computeBoundingSphere()
  return geometry
}

/** Annulus used for the damp shoreline band that sits partly under the water. */
const radialAnnulus = (
  radius: number,
  outline: readonly number[],
  inner: SurfaceRing,
  outer: SurfaceRing,
): BufferGeometry => {
  const positions: number[] = []
  for (const ring of [inner, outer]) {
    for (let i = 0; i < RADIAL_SEGMENTS; i++) {
      const angle = (i / RADIAL_SEGMENTS) * Math.PI * 2
      const r = radius * ring.scale * outline[i]
      positions.push(Math.cos(angle) * r, ring.height, Math.sin(angle) * r)
    }
  }
  const indices: number[] = []
  for (let i = 0; i < RADIAL_SEGMENTS; i++) {
    const next = (i + 1) % RADIAL_SEGMENTS
    indices.push(i, next, RADIAL_SEGMENTS + i, next, RADIAL_SEGMENTS + next, RADIAL_SEGMENTS + i)
  }
  const geometry = new BufferGeometry()
  geometry.setAttribute('position', new BufferAttribute(new Float32Array(positions), 3))
  geometry.setIndex(indices)
  geometry.computeVertexNormals()
  geometry.computeBoundingSphere()
  return geometry
}

/** One mesh containing a complete crown of tapered, segmented, drooping leaves. */
const palmCrownGeometry = (rand: () => number, frondCount: number): BufferGeometry => {
  const positions: number[] = []
  const indices: number[] = []
  const segments = 6
  for (let frond = 0; frond < frondCount; frond++) {
    const angle = (frond / frondCount) * Math.PI * 2 + (rand() - 0.5) * 0.34
    const length = 3.2 + rand() * 1.6
    const droop = 1.15 + rand() * 0.8
    const base = positions.length / 3
    const radialX = Math.cos(angle)
    const radialZ = Math.sin(angle)
    const sideX = -radialZ
    const sideZ = radialX
    for (let segment = 0; segment <= segments; segment++) {
      const t = segment / segments
      const reach = length * t
      const y = 0.22 * Math.sin(Math.PI * t) - droop * Math.pow(t, 1.65)
      const width = 0.04 + 0.72 * Math.pow(Math.sin(Math.PI * t), 0.7)
      const centerX = radialX * reach
      const centerZ = radialZ * reach
      positions.push(centerX + sideX * width * 0.5, y, centerZ + sideZ * width * 0.5)
      positions.push(centerX - sideX * width * 0.5, y, centerZ - sideZ * width * 0.5)
    }
    for (let segment = 0; segment < segments; segment++) {
      const a = base + segment * 2
      const b = a + 1
      const c = a + 2
      const d = a + 3
      indices.push(a, c, b, b, c, d)
    }
  }
  const geometry = new BufferGeometry()
  geometry.setAttribute('position', new BufferAttribute(new Float32Array(positions), 3))
  geometry.setIndex(indices)
  geometry.computeVertexNormals()
  geometry.computeBoundingSphere()
  return geometry
}

const makePalm = (
  rand: () => number,
  trunkGeometry: CylinderGeometry,
  trunkMat: MeshStandardMaterial,
  frondMat: MeshStandardMaterial,
): Group => {
  const palm = new Group()
  palm.userData['kind'] = 'palm'
  const height = 7 + rand() * 4
  const lean = 0.06 + rand() * 0.13

  const trunk = new Mesh(trunkGeometry, trunkMat)
  trunk.name = 'palm-trunk'
  trunk.scale.y = height
  trunk.position.y = height / 2
  palm.add(trunk)

  const crown = new Mesh(palmCrownGeometry(rand, 7 + Math.floor(rand() * 3)), frondMat)
  crown.name = 'palm-crown'
  crown.position.y = height
  crown.rotation.y = rand() * Math.PI * 2
  palm.add(crown)

  palm.rotation.z = lean
  palm.rotation.y = rand() * Math.PI * 2
  return palm
}

const makeIsland = (
  spec: IslandSpec,
  mats: {
    sand: MeshStandardMaterial
    wetSand: MeshStandardMaterial
    veg: MeshStandardMaterial
    trunk: MeshStandardMaterial
    frond: MeshStandardMaterial
  },
  trunkGeometry: CylinderGeometry,
): Group => {
  const island = new Group()
  island.name = `island-${spec.seed}`
  island.position.set(spec.x, 0, spec.z)
  const rand = mulberry32(spec.seed)
  const profile: TerrainProfile = {
    outline: createOutline(rand),
    beachHeight: spec.radius * (0.065 + rand() * 0.025),
    vegetationScale: 0.48 + rand() * 0.12,
    vegetationHeight: spec.radius * (0.07 + rand() * 0.045),
  }

  const sand = new Mesh(
    radialSurface(spec.radius, profile.outline, profile.beachHeight, [
      { scale: 0.34, height: profile.beachHeight * 0.84 },
      { scale: 0.72, height: profile.beachHeight * 0.28 },
      { scale: 1, height: -0.62 },
    ]),
    mats.sand,
  )
  sand.name = 'terrain-sand'
  island.add(sand)

  const wetShore = new Mesh(
    radialAnnulus(
      spec.radius,
      profile.outline,
      { scale: 0.88, height: -0.05 },
      { scale: 1.035, height: -0.68 },
    ),
    mats.wetSand,
  )
  wetShore.name = 'shore-wet'
  island.add(wetShore)

  const vegetationBase = profile.beachHeight * 0.47
  const vegetation = new Mesh(
    radialSurface(spec.radius, profile.outline, vegetationBase + profile.vegetationHeight, [
      { scale: profile.vegetationScale * 0.48, height: vegetationBase + profile.vegetationHeight * 0.72 },
      { scale: profile.vegetationScale, height: vegetationBase + 0.03 },
    ]),
    mats.veg,
  )
  vegetation.name = 'terrain-vegetation'
  island.add(vegetation)

  // Seat each trunk on the actual faceted terrain, not an analytic cone guess.
  // This one-time construction raycast avoids hovering trees while keeping the
  // per-frame render path completely static.
  island.updateMatrixWorld(true)
  const terrain = [vegetation, sand, wetShore]
  const ray = new Raycaster()
  const down = new Vector3(0, -1, 0)
  for (let i = 0; i < spec.palms; i++) {
    const palm = makePalm(rand, trunkGeometry, mats.trunk, mats.frond)
    const angle = rand() * Math.PI * 2
    const edge = spec.radius * outlineAt(profile.outline, angle)
    const distance = edge * (0.18 + rand() * 0.54)
    const x = Math.cos(angle) * distance
    const z = Math.sin(angle) * distance
    ray.set(new Vector3(spec.x + x, 100, spec.z + z), down)
    const ground = ray.intersectObjects(terrain, false)[0]
    palm.position.set(x, ground ? ground.point.y : vegetationBase, z)
    island.add(palm)
  }

  return island
}

export const createIslands = (): Group => {
  const group = new Group()
  group.name = 'islands'
  const mats = {
    sand: new MeshStandardMaterial({ color: SAND, roughness: 0.96, flatShading: true }),
    wetSand: new MeshStandardMaterial({ color: WET_SAND, roughness: 0.78, metalness: 0.04, flatShading: true }),
    veg: new MeshStandardMaterial({ color: VEGETATION, roughness: 0.92, flatShading: true }),
    trunk: new MeshStandardMaterial({ color: TRUNK, roughness: 0.88, flatShading: true }),
    frond: new MeshStandardMaterial({ color: FROND, roughness: 0.82, side: DoubleSide, flatShading: true }),
  }
  const trunkGeometry = new CylinderGeometry(0.14, 0.31, 1, 7)
  for (const spec of ISLAND_SPECS) group.add(makeIsland(spec, mats, trunkGeometry))
  return group
}
