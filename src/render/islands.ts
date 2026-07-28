import {
  BufferAttribute,
  BufferGeometry,
  Color,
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
const VEGETATION = 0x5d7358
const FROND = 0x53805a
const TRUNK = 0x8a6a42
/**
 * Radial resolution of the terrain surfaces.
 *
 * Raised from 28 for one specific artefact: the beach shelf crosses the water
 * plane between two rings, so the waterline IS the silhouette of that band, and
 * at 28 segments it read as a hard-edged olive polygon sitting on the sea rather
 * than a shore. Tripling the segments plus the extra rings around y=0 below
 * turns that polygon back into a curve. It is still one draw call per surface.
 */
const RADIAL_SEGMENTS = 72
/**
 * Height (m) over which the terrain's vertex colour ramps from dry to soaked,
 * and then from soaked into the water's own colour at and below the waterline.
 * Without it the shore changes value in a single hard step at y = 0.
 */
const WET_BAND_M = 0.9
/** What a submerged shelf looks like through a metre of this sea — the colour
 *  the shore has to arrive at by the time it goes under, or the intersection
 *  reads as a decal laid over the surface. */
const SUBMERGED = 0x2f5a55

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

const WET = new Color(WET_SAND)
const DEEP = new Color(SUBMERGED)
const scratchColor = new Color()

/**
 * Vertex tint for a terrain vertex at world height `y`.
 *
 * Dry above the wet band, soaked at the waterline, and the sea's own colour
 * below it. This is what removes the hard edge at the shore: the geometry still
 * crosses y = 0, but by the time it does its colour already matches the water,
 * so the intersection has nothing to draw a line with.
 */
const shoreTint = (base: Color, y: number, out: Color): Color => {
  if (y >= WET_BAND_M) return out.copy(base)
  const wetness = 1 - Math.max(0, y) / WET_BAND_M
  out.copy(base).lerp(WET, wetness * 0.85)
  if (y < 0) out.lerp(DEEP, Math.min(1, -y / 0.45))
  return out
}

/** Build a filled radial surface with shared vertices and fair facet normals. */
const radialSurface = (
  radius: number,
  outline: readonly number[],
  centerHeight: number,
  rings: readonly SurfaceRing[],
  tint?: Color,
): BufferGeometry => {
  const positions: number[] = [0, centerHeight, 0]
  const colors: number[] = []
  const pushColor = (y: number): void => {
    if (!tint) return
    shoreTint(tint, y, scratchColor)
    colors.push(scratchColor.r, scratchColor.g, scratchColor.b)
  }
  pushColor(centerHeight)
  for (const ring of rings) {
    for (let i = 0; i < RADIAL_SEGMENTS; i++) {
      const angle = (i / RADIAL_SEGMENTS) * Math.PI * 2
      const r = radius * ring.scale * outline[i]
      positions.push(Math.cos(angle) * r, ring.height, Math.sin(angle) * r)
      pushColor(ring.height)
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
  if (tint) geometry.setAttribute('color', new BufferAttribute(new Float32Array(colors), 3))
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
  tint?: Color,
): BufferGeometry => {
  const positions: number[] = []
  const colors: number[] = []
  for (const ring of [inner, outer]) {
    for (let i = 0; i < RADIAL_SEGMENTS; i++) {
      const angle = (i / RADIAL_SEGMENTS) * Math.PI * 2
      const r = radius * ring.scale * outline[i]
      positions.push(Math.cos(angle) * r, ring.height, Math.sin(angle) * r)
      if (tint) {
        shoreTint(tint, ring.height, scratchColor)
        colors.push(scratchColor.r, scratchColor.g, scratchColor.b)
      }
    }
  }
  const indices: number[] = []
  for (let i = 0; i < RADIAL_SEGMENTS; i++) {
    const next = (i + 1) % RADIAL_SEGMENTS
    indices.push(i, next, RADIAL_SEGMENTS + i, next, RADIAL_SEGMENTS + next, RADIAL_SEGMENTS + i)
  }
  const geometry = new BufferGeometry()
  geometry.setAttribute('position', new BufferAttribute(new Float32Array(positions), 3))
  if (tint) geometry.setAttribute('color', new BufferAttribute(new Float32Array(colors), 3))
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

  // Extra rings bracket the waterline. The beach used to shelve from +0.28 of
  // the beach height straight to -0.62 in one band, so the y = 0 crossing was a
  // single chord per segment and the shore silhouette was a visible polygon.
  const sand = new Mesh(
    radialSurface(
      spec.radius,
      profile.outline,
      profile.beachHeight,
      [
        { scale: 0.34, height: profile.beachHeight * 0.84 },
        { scale: 0.72, height: profile.beachHeight * 0.28 },
        { scale: 0.93, height: 0.34 },
        { scale: 0.985, height: 0.02 },
        { scale: 1, height: -0.62 },
      ],
      new Color(SAND),
    ),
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
      new Color(WET_SAND),
    ),
    mats.wetSand,
  )
  wetShore.name = 'shore-wet'
  island.add(wetShore)

  const vegetationBase = profile.beachHeight * 0.47
  const vegetation = new Mesh(
    radialSurface(
      spec.radius,
      profile.outline,
      vegetationBase + profile.vegetationHeight,
      [
        { scale: profile.vegetationScale * 0.48, height: vegetationBase + profile.vegetationHeight * 0.72 },
        { scale: profile.vegetationScale, height: vegetationBase + 0.03 },
      ],
      new Color(VEGETATION),
    ),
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
  // vertexColors on the terrain surfaces: the shore ramp is baked into the mesh
  // (see shoreTint), so the material colour is white and the geometry carries
  // the wet band. Every one of these is fogged — deliberately not opted out —
  // because the distance haze is what has to dissolve a cay before it dissolves
  // the water in front of it, and the render order otherwise puts the sharpest
  // thing in frame at the farthest point in it.
  const mats = {
    sand: new MeshStandardMaterial({ vertexColors: true, roughness: 0.96, flatShading: true }),
    wetSand: new MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.78,
      metalness: 0.04,
      flatShading: true,
    }),
    veg: new MeshStandardMaterial({ vertexColors: true, roughness: 0.92, flatShading: true }),
    trunk: new MeshStandardMaterial({ color: TRUNK, roughness: 0.88, flatShading: true }),
    frond: new MeshStandardMaterial({ color: FROND, roughness: 0.82, side: DoubleSide, flatShading: true }),
  }
  const trunkGeometry = new CylinderGeometry(0.14, 0.31, 1, 7)
  for (const spec of ISLAND_SPECS) group.add(makeIsland(spec, mats, trunkGeometry))
  return group
}
