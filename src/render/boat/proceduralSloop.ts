import {
  BoxGeometry,
  BufferAttribute,
  BufferGeometry,
  Color,
  CylinderGeometry,
  DoubleSide,
  Group,
  Mesh,
  MeshStandardMaterial,
} from 'three'
import { RENDER_PARAMS } from '../renderParams'
import type { BoatRig } from './rigContract'

/**
 * A stylized-but-warm low-poly keelboat (~J/24 scale) built from Three.js
 * primitives. It is the v1 stand-in for a real GLTF model (the tracked
 * follow-up is MCR-185); the BoatRig contract is exactly what makes that swap
 * a drop-in. Warm wood-and-canvas, not a toy: MeshStandardMaterial with the
 * DESIGN.md "Cat's Paw" palette and sensible roughness/metalness.
 *
 * LOCAL frame (matches frameAdapter / the rest of the project):
 *   bow toward -Z, stern toward +Z, starboard +X, port -X, up +Y, waterline y=0.
 *
 * Side profile (looking from port, -X, so -Z is to the LEFT):
 *
 *        mast top (+10)
 *           |
 *           |  ╲ mainsail
 *  jib ◿    |   ╲
 *      ╲    |    ╲___ boom ──► aft (+Z)
 *   ____╲___|________________
 *  / bow(-Z)  deck (y≈0.4)  stern(+Z) ╲   rudder pivot (0,-0.2,+3.2)
 *  ╲________________________________╱     │ blade hangs down (-Y)
 *            ▼ keel fin (-Y)
 *
 *   gooseneck/boom pivot ≈ (0,  1.2, -0.5)   just above deck, at the mast
 *   jib pivot           ≈ (0,  1.0, -2.8)   forward, near the bow/forestay
 *   rudder pivot        ≈ (0, -0.2,  3.2)   at the stern, at/below waterline
 */

const P = RENDER_PARAMS.palette

const wood = (color: number): MeshStandardMaterial =>
  new MeshStandardMaterial({ color: new Color(color), roughness: 0.78, metalness: 0.04 })

const spar = (color: number): MeshStandardMaterial =>
  new MeshStandardMaterial({ color: new Color(color), roughness: 0.5, metalness: 0.12 })

const canvas = (): MeshStandardMaterial =>
  new MeshStandardMaterial({
    color: new Color(P.sailcloth),
    roughness: 0.92,
    metalness: 0,
    side: DoubleSide,
  })

type P3 = readonly [number, number, number]
const lerp3 = (a: P3, b: P3, t: number): P3 => [
  a[0] + (b[0] - a[0]) * t,
  a[1] + (b[1] - a[1]) * t,
  a[2] + (b[2] - a[2]) * t,
]

/**
 * A wind-filled triangular sail with camber (draft) so it reads as curved
 * canvas, not a flat plane. Corners are tack (foot/luff), head (apex), clew
 * (foot/leech). The surface is a grid lofted between the luff (tack->head) and
 * the leech (clew->head); each interior point bulges to leeward (local +X *
 * bulgeSign) by a parabolic chord profile that tapers to zero at the luff,
 * leech, and apex. Camber is baked in local space, so it rides the boom pivot.
 *
 *   head ●
 *        |\
 *   luff | \  leech     draft bulges out of the page (leeward)
 *        |  \
 *   tack ●---● clew
 *        foot
 */
const curvedSail = (
  tack: P3,
  head: P3,
  clew: P3,
  segments: number,
  camberMax: number,
  bulgeSign: number,
): BufferGeometry => {
  const grid: P3[][] = []
  for (let i = 0; i <= segments; i++) {
    const s = i / segments // 0 at the foot, 1 at the head
    const luffPt = lerp3(tack, head, s)
    const leechPt = lerp3(clew, head, s)
    const row: P3[] = []
    for (let j = 0; j <= segments; j++) {
      const c = j / segments // 0 at the luff, 1 at the leech
      const p = lerp3(luffPt, leechPt, c)
      // Parabolic draft, max mid-chord, easing off toward the head.
      const draft = camberMax * (4 * c * (1 - c)) * (1 - s * 0.4)
      row.push([p[0] + bulgeSign * draft, p[1], p[2]])
    }
    grid.push(row)
  }

  const positions: number[] = []
  for (let i = 0; i < segments; i++) {
    for (let j = 0; j < segments; j++) {
      const a = grid[i][j]
      const b = grid[i][j + 1]
      const c = grid[i + 1][j]
      const d = grid[i + 1][j + 1]
      positions.push(...a, ...b, ...c, ...b, ...d, ...c)
    }
  }

  const geo = new BufferGeometry()
  geo.setAttribute('position', new BufferAttribute(new Float32Array(positions), 3))
  geo.computeVertexNormals()
  return geo
}

/**
 * Build the stylized sloop and return the live rig handles. Every contract
 * node (hull, mast, boom, jib, rudder) is .name'd so validateRig(root) passes.
 */
export const createProceduralSloop = (): BoatRig => {
  const root = new Group()
  const yaw = new Group()
  const heel = new Group()
  root.add(yaw)
  yaw.add(heel)

  // --- Hull: a low-poly chined shape. Wider/taller amidships, tapered to a
  //     fine bow at -Z and a fuller stern at +Z. Custom BufferGeometry reads
  //     better than a bare box; built as a lofted ring of stations. ---
  const hull = buildHull()
  hull.name = 'hull'
  heel.add(hull)

  // Deck cap: a thin shaped box just at the sheer line.
  const deck = new Mesh(new BoxGeometry(2.0, 0.08, 6.2), wood(P.teak))
  deck.position.set(0, 0.42, 0.1)
  hull.add(deck)

  // Cockpit hint: a small recessed coaming aft of the mast.
  const coaming = new Mesh(new BoxGeometry(1.2, 0.18, 2.0), wood(P.bronze))
  coaming.position.set(0, 0.5, 1.4)
  hull.add(coaming)

  // Keel fin under the hull (not a contract node) — gives the silhouette ballast.
  const keel = new Mesh(new BoxGeometry(0.18, 1.4, 1.6), spar(P.tar))
  keel.position.set(0, -1.0, 0.3)
  hull.add(keel)
  // Bulb at the keel root for that fin-keel read.
  const bulb = new Mesh(new BoxGeometry(0.32, 0.26, 1.3), spar(P.tar))
  bulb.position.set(0, -1.65, 0.3)
  hull.add(bulb)

  // --- Mast: thin tall cylinder a touch forward of center, deck → ~+10m. ---
  const mastHeight = 10
  const mast = new Mesh(new CylinderGeometry(0.07, 0.09, mastHeight, 8), spar(P.tar))
  mast.name = 'mast'
  // CylinderGeometry is centered on its own origin, so lift it half its height.
  mast.position.set(0, 0.4 + mastHeight / 2, -0.5)
  heel.add(mast)

  // --- Boom + mainsail: a pivot at the gooseneck. Children extend AFT (+Z) so
  //     boom.rotation.y = 0 puts the boom straight astern. ---
  const boom = new Group()
  boom.name = 'boom'
  const gooseneck = { x: 0, y: 1.2, z: -0.5 }
  boom.position.set(gooseneck.x, gooseneck.y, gooseneck.z)

  const boomLength = 3.5
  const boomSpar = new Mesh(new CylinderGeometry(0.05, 0.05, boomLength, 6), spar(P.tar))
  // Cylinder's long axis is Y by default; rotate it to lie along Z, then push
  // its midpoint aft so the spar runs from the gooseneck back to its clew.
  boomSpar.rotation.x = Math.PI / 2
  boomSpar.position.set(0, 0, boomLength / 2)
  boom.add(boomSpar)

  // Mainsail: luff up the mast (local -Y..+up along the mast), foot along the
  // boom (+Z), leech the hypotenuse. Corners are LOCAL to the boom pivot:
  //   tack  at the gooseneck            (0, 0, 0)
  //   head  up the mast                 (0, +mainLuff, 0)
  //   clew  at the boom end             (0, 0, +boomLength)
  const mainLuff = mastHeight - 1.4
  const mainsail = new Mesh(
    curvedSail([0, 0, 0], [0, mainLuff, 0], [0, 0, boomLength], 8, 0.6, 1),
    canvas(),
  )
  boom.add(mainsail)
  heel.add(boom)

  // --- Jib: a pivot near the bow; child foresail from the forestay back/up. ---
  const jib = new Group()
  jib.name = 'jib'
  jib.position.set(0, 1.0, -2.8)
  // Corners LOCAL to the jib pivot:
  //   tack at the bow/forestay foot     (0, 0, 0)
  //   head up the forestay              (0, +jibLuff, 0)
  //   clew aft toward the mast          (0, +0.4, +jibFoot)
  const jibLuff = 6.5
  const jibFoot = 2.3
  const jibSail = new Mesh(
    curvedSail([0, 0, 0], [0, jibLuff, 0], [0, 0.4, jibFoot], 8, 0.4, 1),
    canvas(),
  )
  jib.add(jibSail)
  heel.add(jib)

  // --- Rudder: a pivot at the stern, at/below the waterline; blade hangs down. ---
  const rudder = new Group()
  rudder.name = 'rudder'
  rudder.position.set(0, -0.2, 3.2)
  const rudderBlade = new Mesh(new BoxGeometry(0.04, 1.2, 0.5), spar(P.tar))
  // Blade extends DOWN (-Y) from the pivot.
  rudderBlade.position.set(0, -0.6, 0.1)
  rudder.add(rudderBlade)
  heel.add(rudder)

  return { root, yaw, heel, boom, jib, rudder }
}

/**
 * A lofted low-poly hull: a handful of cross-section stations from bow (-Z) to
 * stern (+Z), each a quad ring, skinned with side/bottom triangles. Fine entry
 * forward, fuller and slightly higher freeboard aft. Returns a named-able Mesh.
 */
const buildHull = (): Mesh => {
  // Each station: [z, halfBeam, bottomY, sheerY]. Bow is fine (small beam),
  // amidships is widest, stern is fuller. The vee is deeper amidships.
  const stations: ReadonlyArray<readonly [number, number, number, number]> = [
    [-3.5, 0.05, 0.05, 0.45], // stem at the bow tip
    [-2.6, 0.55, -0.45, 0.42],
    [-1.2, 1.05, -0.7, 0.4],
    [0.0, 1.25, -0.75, 0.4], // amidships, max beam
    [1.4, 1.15, -0.6, 0.42],
    [2.6, 0.85, -0.4, 0.45],
    [3.3, 0.55, -0.2, 0.48], // transom
  ]

  const positions: number[] = []
  const pushTri = (
    ax: number, ay: number, az: number,
    bx: number, by: number, bz: number,
    cx: number, cy: number, cz: number,
  ): void => {
    positions.push(ax, ay, az, bx, by, bz, cx, cy, cz)
  }

  // For each station build 4 ring points (port sheer, port bottom/keel,
  // stbd bottom/keel, stbd sheer) and skin consecutive stations as quads.
  const ring = (s: readonly [number, number, number, number]) => {
    const [z, hb, by, sy] = s
    return {
      portSheer: [-hb, sy, z] as const,
      portBottom: [-hb * 0.25, by, z] as const,
      stbdBottom: [hb * 0.25, by, z] as const,
      stbdSheer: [hb, sy, z] as const,
    }
  }

  for (let i = 0; i < stations.length - 1; i++) {
    const a = ring(stations[i])
    const b = ring(stations[i + 1])
    // Quad helper: skin a quad (p0,p1 fwd ; p2,p3 aft) as two triangles.
    const quad = (
      p0: readonly [number, number, number], p1: readonly [number, number, number],
      p2: readonly [number, number, number], p3: readonly [number, number, number],
    ) => {
      pushTri(p0[0], p0[1], p0[2], p1[0], p1[1], p1[2], p2[0], p2[1], p2[2])
      pushTri(p1[0], p1[1], p1[2], p3[0], p3[1], p3[2], p2[0], p2[1], p2[2])
    }
    // Port topside, port bottom, starboard bottom, starboard topside.
    quad(a.portSheer, a.portBottom, b.portSheer, b.portBottom)
    quad(a.portBottom, a.stbdBottom, b.portBottom, b.stbdBottom)
    quad(a.stbdBottom, a.stbdSheer, b.stbdBottom, b.stbdSheer)
  }

  // Cap the bow and the transom so the hull reads solid, not a shell.
  const bow = ring(stations[0])
  pushTri(...bow.portSheer, ...bow.portBottom, ...bow.stbdBottom)
  pushTri(...bow.portSheer, ...bow.stbdBottom, ...bow.stbdSheer)
  const stern = ring(stations[stations.length - 1])
  pushTri(...stern.stbdSheer, ...stern.stbdBottom, ...stern.portBottom)
  pushTri(...stern.stbdSheer, ...stern.portBottom, ...stern.portSheer)

  const geo = new BufferGeometry()
  geo.setAttribute('position', new BufferAttribute(new Float32Array(positions), 3))
  geo.computeVertexNormals()
  return new Mesh(geo, wood(P.teak))
}
