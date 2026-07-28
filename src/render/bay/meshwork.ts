import { BufferAttribute, BufferGeometry, Color } from 'three'

/**
 * An append-only vertex / colour / index accumulator, and the reason a whole
 * city is one draw call.
 *
 * Every layer of the bay — seventy towers, two miles of mangrove, a causeway
 * and its piers — is merged into a single BufferGeometry through this. The
 * obvious alternative, a Mesh per building, costs a hundred draw calls for
 * something that occupies forty pixels of the frame; worse, a hundred separate
 * distant objects is a hundred chances for three's per-object sort to interleave
 * the skyline with the sea in front of it.
 *
 * Colour is carried per vertex rather than per material because the whole
 * grading strategy for distance (see `palette.ts`) is *value* variation inside a
 * layer, which a shared material cannot express.
 */
export interface Meshwork {
  /** Append one vertex; returns its index, which the face helpers consume. */
  vertex(x: number, y: number, z: number, color: Color): number
  tri(a: number, b: number, c: number): void
  /** Quad as two triangles, a-b-c and a-c-d. Winding follows the given order. */
  quad(a: number, b: number, c: number, d: number): void
  /** Number of vertices appended so far. */
  readonly count: number
  build(): BufferGeometry
}

export const createMeshwork = (): Meshwork => {
  const positions: number[] = []
  const colors: number[] = []
  const indices: number[] = []
  return {
    vertex(x, y, z, color) {
      positions.push(x, y, z)
      colors.push(color.r, color.g, color.b)
      return positions.length / 3 - 1
    },
    tri(a, b, c) {
      indices.push(a, b, c)
    },
    quad(a, b, c, d) {
      indices.push(a, b, c, a, c, d)
    },
    get count() {
      return positions.length / 3
    },
    build() {
      const geometry = new BufferGeometry()
      geometry.setAttribute('position', new BufferAttribute(new Float32Array(positions), 3))
      geometry.setAttribute('color', new BufferAttribute(new Float32Array(colors), 3))
      geometry.setIndex(indices)
      // Normals are computed even though every bay material is flat-shaded:
      // three's flat shading derives the normal in the fragment shader, but the
      // attribute must still exist for the standard material to compile, and
      // MeshBasicMaterial ignores it at no cost.
      geometry.computeVertexNormals()
      geometry.computeBoundingSphere()
      return geometry
    },
  }
}

export interface BoxSpec {
  /** Centre of the footprint, in world metres. */
  readonly x: number
  readonly z: number
  /** Footprint half-extents before rotation. */
  readonly halfWidth: number
  readonly halfDepth: number
  /** Bottom and top of the prism (world Y). */
  readonly base: number
  readonly top: number
  /** Yaw about +Y, radians. A few degrees of it stops a row reading as a comb. */
  readonly rotY?: number
  readonly side: Color
  readonly roof?: Color
}

/**
 * A vertical prism: four walls and a roof, no floor.
 *
 * The floor is omitted deliberately — it is never visible (the box always sits
 * on or in something) and at these distances every triangle skipped is a
 * triangle that cannot alias.
 */
export const pushBox = (mesh: Meshwork, spec: BoxSpec): void => {
  const { x, z, halfWidth: hw, halfDepth: hd, base, top, side } = spec
  const rot = spec.rotY ?? 0
  const cos = Math.cos(rot)
  const sin = Math.sin(rot)
  const corners: [number, number][] = [
    [-hw, -hd],
    [hw, -hd],
    [hw, hd],
    [-hw, hd],
  ].map(([lx, lz]) => [x + lx * cos + lz * sin, z - lx * sin + lz * cos])

  const low = corners.map(([cx, cz]) => mesh.vertex(cx, base, cz, side))
  const high = corners.map(([cx, cz]) => mesh.vertex(cx, top, cz, side))
  for (let i = 0; i < 4; i++) {
    const j = (i + 1) % 4
    mesh.quad(low[j], low[i], high[i], high[j])
  }

  const roof = spec.roof ?? side
  const cap = corners.map(([cx, cz]) => mesh.vertex(cx, top, cz, roof))
  mesh.quad(cap[0], cap[3], cap[2], cap[1])
}

export interface PrismSpec {
  readonly x: number
  readonly z: number
  readonly base: number
  readonly top: number
  readonly radiusBase: number
  readonly radiusTop: number
  /** Sides of the n-gon. Six is plenty for anything two kilometres out. */
  readonly sides: number
  readonly color: Color
  readonly cap?: Color
}

/**
 * A tapered n-gon prism: lighthouse tower, piling, chimney.
 *
 * Kept as a hand-rolled prism rather than a `CylinderGeometry` so it lands in
 * the same merged buffer as everything around it — a lighthouse that costs its
 * own draw call would be the most expensive object in the bay by an order of
 * magnitude, for eight pixels.
 */
export const pushPrism = (mesh: Meshwork, spec: PrismSpec): void => {
  const { x, z, base, top, sides, color } = spec
  const low: number[] = []
  const high: number[] = []
  for (let i = 0; i < sides; i++) {
    const angle = (i / sides) * Math.PI * 2
    const cos = Math.cos(angle)
    const sin = Math.sin(angle)
    low.push(mesh.vertex(x + cos * spec.radiusBase, base, z + sin * spec.radiusBase, color))
    high.push(mesh.vertex(x + cos * spec.radiusTop, top, z + sin * spec.radiusTop, color))
  }
  for (let i = 0; i < sides; i++) {
    const j = (i + 1) % sides
    mesh.quad(low[j], low[i], high[i], high[j])
  }
  const capColor = spec.cap ?? color
  const centre = mesh.vertex(x, top, z, capColor)
  const rim = Array.from({ length: sides }, (_, i) => {
    const angle = (i / sides) * Math.PI * 2
    return mesh.vertex(x + Math.cos(angle) * spec.radiusTop, top, z + Math.sin(angle) * spec.radiusTop, capColor)
  })
  for (let i = 0; i < sides; i++) mesh.tri(centre, rim[i], rim[(i + 1) % sides])
}

export interface RibbonPoint {
  readonly x: number
  readonly z: number
  /** Height of the seaward crest at this station (world Y). */
  readonly crest: number
  readonly face: Color
  readonly top: Color
}

export interface RibbonSpec {
  /** Unit vector pointing away from the water, in world XZ. */
  readonly inland: readonly [number, number]
  /** How far the ribbon runs inland (m) before its back edge drops. */
  readonly depth: number
  /** Bottom of the seaward face (world Y). Negative: see `index.ts` on skirts. */
  readonly base: number
  /** Back-edge crest as a fraction of the seaward crest. */
  readonly backScale?: number
}

/**
 * An extruded coastline: a seaward wall, a top deck running inland, and a back
 * wall. Built from a polyline so a shoreline can bend.
 *
 * This is the shape of every piece of land in the bay that is not a building.
 * Biscayne Bay's edges genuinely are this: a flat mangrove fringe standing a few
 * metres out of the water with a canopy on top and nothing behind it that can be
 * seen from a boat. Modelling them as islands with terrain (what this replaced)
 * spends every triangle on relief that does not exist here, and produces the
 * hard shoreline polygon at the water plane that a flat wall simply cannot have.
 */
export const pushRibbon = (mesh: Meshwork, points: readonly RibbonPoint[], spec: RibbonSpec): void => {
  if (points.length < 2) return
  const [ix, iz] = spec.inland
  const back = spec.backScale ?? 0.72

  const stations = points.map((p) => {
    const bx = p.x + ix * spec.depth
    const bz = p.z + iz * spec.depth
    return {
      seaBase: mesh.vertex(p.x, spec.base, p.z, p.face),
      seaCrest: mesh.vertex(p.x, p.crest, p.z, p.face),
      topFront: mesh.vertex(p.x, p.crest, p.z, p.top),
      topBack: mesh.vertex(bx, p.crest * back, bz, p.top),
      backCrest: mesh.vertex(bx, p.crest * back, bz, p.face),
      backBase: mesh.vertex(bx, spec.base, bz, p.face),
    }
  })

  for (let i = 0; i < stations.length - 1; i++) {
    const a = stations[i]
    const b = stations[i + 1]
    mesh.quad(a.seaBase, b.seaBase, b.seaCrest, a.seaCrest)
    mesh.quad(a.topFront, b.topFront, b.topBack, a.topBack)
    mesh.quad(a.backCrest, b.backCrest, b.backBase, a.backBase)
  }
}
