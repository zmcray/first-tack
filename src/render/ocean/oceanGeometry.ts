import { BufferAttribute, BufferGeometry, Sphere, Vector3 } from 'three'

/**
 * The ocean's mesh: a camera-centred radial disc whose rings grow
 * geometrically outward.
 *
 * Why not a big subdivided plane. A 10 km plane dense enough to carry a 3 m
 * wave near the eye would need billions of triangles, and one coarse enough to
 * fit in memory carries no displacement at all — which is exactly why the
 * surface it replaces reads as polished linoleum. Detail has to be spent where
 * the camera is, and a radial disc spends it that way by construction: cell
 * size is proportional to distance, so every triangle covers roughly the same
 * solid angle whether it is two metres or two kilometres away.
 *
 * Why this is not a LOD scheme with levels. There are no levels, so there is
 * nothing to pop. The topology is built once and never changes; the mesh is
 * simply translated to sit under the camera each frame. Anchoring is handled in
 * the shader, which evaluates the wave field at WORLD coordinates — so sliding
 * the mesh moves the sampling grid, never the waves. The sea stays nailed to
 * the world while the detail budget follows the eye.
 *
 * Why the rings are staggered. Un-staggered, every vertex lies on one of
 * `angularSegments` rays out of the camera, and any wave whose crest spacing
 * approaches the arc spacing beats against that radial lattice into visible
 * spokes. Offsetting alternate rings by half an angular step turns the quad
 * lattice into a triangular one and destroys the alignment without introducing
 * a single T-junction.
 */

export interface OceanGeometryOptions {
  /** Vertices around each ring. Also fixes the angular cell size, 2*pi/this. */
  readonly angularSegments: number
  /** Radius (m) of the innermost ring. Inside it, a single triangle fan. */
  readonly innerRadiusM: number
  /** Radius (m) of the outermost ring. Must exceed the fog's opaque distance. */
  readonly outerRadiusM: number
  /**
   * Radial growth per ring. Set slightly above the angular step so radial cells
   * run a little longer than they are wide: cells elongate along the view ray,
   * which is the direction the eye foreshortens anyway, and it buys back a
   * third of the ring count.
   */
  readonly radialGrowth: number
}

export const DEFAULT_OCEAN_GEOMETRY: OceanGeometryOptions = {
  angularSegments: 384,
  innerRadiusM: 0.6,
  outerRadiusM: 12000,
  radialGrowth: 1.024,
}

export interface OceanMeshGeometry {
  readonly geometry: BufferGeometry
  /**
   * Local cell edge per metre of distance from the camera (the arc length
   * between neighbouring vertices, divided by radius). The shader multiplies
   * this by a vertex's distance to decide which wave components it can still
   * resolve, so the wave LOD and the tessellation can never disagree about how
   * big a cell is.
   */
  readonly cellSlope: number
  /** Cell edge (m) inside the innermost ring, where the slope form underflows. */
  readonly cellFloor: number
  readonly vertexCount: number
}

export const createOceanGeometry = (
  options: OceanGeometryOptions = DEFAULT_OCEAN_GEOMETRY,
): OceanMeshGeometry => {
  const { angularSegments, innerRadiusM, outerRadiusM, radialGrowth } = options

  const ringCount =
    Math.ceil(Math.log(outerRadiusM / innerRadiusM) / Math.log(radialGrowth)) + 1
  const angleStep = (Math.PI * 2) / angularSegments

  // Ring 0 is the innermost circle; the centre disc is a fan onto vertex 0.
  const vertexCount = 1 + ringCount * angularSegments
  const positions = new Float32Array(vertexCount * 3)

  // Vertex 0: the centre. Directly under the camera.
  positions[0] = 0
  positions[1] = 0
  positions[2] = 0

  for (let ring = 0; ring < ringCount; ring++) {
    const radius = Math.min(outerRadiusM, innerRadiusM * radialGrowth ** ring)
    // Half-step stagger on alternate rings -> triangular lattice, no spokes.
    const phase = (ring & 1) * angleStep * 0.5
    for (let seg = 0; seg < angularSegments; seg++) {
      const angle = seg * angleStep + phase
      const v = (1 + ring * angularSegments + seg) * 3
      positions[v] = Math.cos(angle) * radius
      positions[v + 1] = 0
      positions[v + 2] = Math.sin(angle) * radius
    }
  }

  const quadCount = (ringCount - 1) * angularSegments
  const indices = new Uint32Array(angularSegments * 3 + quadCount * 6)
  let w = 0

  // Centre fan.
  for (let seg = 0; seg < angularSegments; seg++) {
    const a = 1 + seg
    const b = 1 + ((seg + 1) % angularSegments)
    indices[w++] = 0
    indices[w++] = b
    indices[w++] = a
  }

  // Ring bands. Winding is chosen so faces point +Y with the disc laid in XZ.
  for (let ring = 0; ring < ringCount - 1; ring++) {
    const inner = 1 + ring * angularSegments
    const outer = inner + angularSegments
    for (let seg = 0; seg < angularSegments; seg++) {
      const next = (seg + 1) % angularSegments
      const i0 = inner + seg
      const i1 = inner + next
      const o0 = outer + seg
      const o1 = outer + next
      indices[w++] = i0
      indices[w++] = o1
      indices[w++] = o0
      indices[w++] = i0
      indices[w++] = i1
      indices[w++] = o1
    }
  }

  const geometry = new BufferGeometry()
  geometry.setAttribute('position', new BufferAttribute(positions, 3))
  geometry.setIndex(new BufferAttribute(indices, 1))
  // Computed rather than derived from the positions: displacement pushes
  // vertices off the plane, and an auto-computed sphere would be wrong the
  // moment the sea has any height. Generous on purpose — this mesh is never
  // culled in practice, and a too-tight sphere would blink the ocean out.
  geometry.boundingSphere = new Sphere(new Vector3(0, 0, 0), outerRadiusM * 1.1)

  return {
    geometry,
    cellSlope: angleStep,
    cellFloor: innerRadiusM * angleStep,
    vertexCount,
  }
}
