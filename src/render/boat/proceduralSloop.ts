import {
  BoxGeometry,
  BufferAttribute,
  BufferGeometry,
  Color,
  CylinderGeometry,
  DataTexture,
  DoubleSide,
  Group,
  LinearFilter,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  RepeatWrapping,
  RGBAFormat,
  SphereGeometry,
  UnsignedByteType,
  Vector3,
} from 'three'
import { RENDER_PARAMS } from '../renderParams'
import type { BoatRig, TelltaleMetadata, TelltaleSail, TelltaleSide } from './rigContract'

/**
 * A warm, believable small keelboat (~J/24 scale) built entirely from Three.js
 * geometry. It is the v1 stand-in for a real GLTF model (the tracked follow-up
 * is MCR-185); the BoatRig contract is exactly what makes that swap a drop-in.
 *
 * The whole point of this build is that the boat sits IN the water, not on it:
 * a chined hull with a swept sheer, varnished mahogany topsides above a cream
 * boot stripe at the waterline, a cream deck and toe rail, a low cabin trunk
 * with smoked windows, a cockpit well, wood spars with standing rigging, and
 * cambered (wind-filled) sails. Lit by the baked sky environment map
 * (scene.ts), the brightwork and spars pick up the golden sky and the form
 * reads as a classic daysailer instead of a flat plank.
 *
 * LOCAL frame (matches frameAdapter / the rest of the project):
 *   bow toward -Z, stern toward +Z, starboard +X, port -X, up +Y, waterline y=0.
 *
 *        masthead (+10.5)
 *           |
 *           |  ╲ mainsail
 *  jib ◿    |   ╲
 *      ╲    |    ╲___ boom ──► aft (+Z)
 *   ____╲___|________________
 *  / bow(-Z)  deck (y≈0.7)  stern(+Z) ╲   rudder pivot (0,-0.2,+3.2)
 *  ╲___ white topside ___ boot ______╱     │ blade hangs down (-Y)
 *            ▼ keel fin (-Y)
 */

const P = RENDER_PARAMS.palette
const B = RENDER_PARAMS.boat

// --- Material factories. Each is its own instance so dispose() (scene.ts) frees
//     them cleanly; envMapIntensity is what makes the baked sky read on them. ---

/** Glossy varnished mahogany ... the warm bright-finished topsides of the mockup. */
const brightwork = (): MeshStandardMaterial =>
  new MeshStandardMaterial({
    color: new Color(P.mahogany),
    roughness: 0.3,
    metalness: 0.0,
    envMapIntensity: B.hullEnvIntensity,
    side: DoubleSide,
  })

/** Satin marine paint for the cream deck + cabin (light against the wood). */
const painted = (color: number, roughness = 0.5): MeshStandardMaterial =>
  new MeshStandardMaterial({
    color: new Color(color),
    roughness,
    metalness: 0.0,
    envMapIntensity: B.hullEnvIntensity * 0.7,
    side: DoubleSide,
  })

/** Flat dark paint for antifoul / fittings. */
const paint = (color: number, roughness = 0.55): MeshStandardMaterial =>
  new MeshStandardMaterial({
    color: new Color(color),
    roughness,
    metalness: 0.0,
    envMapIntensity: B.hullEnvIntensity * 0.4,
    side: DoubleSide,
  })

/** Pale varnished wood spar for the mast + boom. */
const sparWood = (): MeshStandardMaterial =>
  new MeshStandardMaterial({
    color: new Color(P.woodSpar),
    roughness: 0.34,
    metalness: 0.0,
    envMapIntensity: B.sparEnvIntensity,
  })

/** Thin dark standing rigging wire. */
const wire = (): MeshStandardMaterial =>
  new MeshStandardMaterial({ color: new Color(P.tar), roughness: 0.5, metalness: 0.3, envMapIntensity: 0.6 })

/** Brushed stainless deck fittings: stanchions, pulpit rail, cleats. */
const sparGrey = (): MeshStandardMaterial =>
  new MeshStandardMaterial({
    color: new Color(P.spar),
    roughness: 0.35,
    metalness: 0.55,
    envMapIntensity: B.sparEnvIntensity,
  })

/** A physical-side telltale. Paired yarns let the wind cue distinguish the
 * windward boundary layer from leeward separation on either tack. */
const telltale = (
  geometry: BoxGeometry,
  material: MeshBasicMaterial,
  sail: TelltaleSail,
  side: TelltaleSide,
  y: number,
  z: number,
  phase: number,
): Mesh => {
  const m = new Mesh(geometry, material)
  m.position.set(side === 'port' ? -0.11 : 0.11, y, z)
  // Named so the wind layer (MCR-169) can find and animate these from the sim
  // frame; they stay children of the boom/jib so they ride the sail.
  m.name = 'telltale'
  const metadata: TelltaleMetadata = { sail, side, phase }
  Object.assign(m.userData, metadata)
  return m
}

const telltalePair = (
  geometry: BoxGeometry,
  materials: { readonly port: MeshBasicMaterial; readonly starboard: MeshBasicMaterial },
  sail: TelltaleSail,
  y: number,
  z: number,
  phase: number,
): [Mesh, Mesh] => [
  telltale(geometry, materials.port, sail, 'port', y, z, phase),
  telltale(geometry, materials.starboard, sail, 'starboard', y, z, phase + 1.7),
]

/** Smoked cabin glazing ... low roughness so it catches a bright sky glint. */
const glass = (): MeshStandardMaterial =>
  new MeshStandardMaterial({
    color: new Color(P.window),
    roughness: 0.12,
    metalness: 0.3,
    envMapIntensity: 1.3,
  })

/**
 * Faint cross-cut panel seams baked into a tileable luminance texture: near-white
 * cloth ruled with a thin slightly-darker line every eighth of the height, plus a
 * whisper of broadseam shading. Multiplies the sailcloth color, so the seams read
 * as soft creases catching the light rather than printed lines — the detail that
 * separates real canvas from a blank triangle. UV.y runs foot->head, so the lines
 * land horizontal across the sail like a real cross-cut main.
 */
const makeSailcloth = (): DataTexture => {
  const w = 8
  const h = 256
  const data = new Uint8Array(w * h * 4)
  const panel = h / 8
  for (let y = 0; y < h; y++) {
    const ry = y % panel
    // Thin seam line (2 px) a touch darker; a hair of overall vertical variation.
    const seam = ry < 2 ? 224 : 252
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4
      data[i] = seam
      data[i + 1] = seam
      data[i + 2] = seam
      data[i + 3] = 255
    }
  }
  const tex = new DataTexture(data, w, h, RGBAFormat, UnsignedByteType)
  tex.wrapS = RepeatWrapping
  tex.wrapT = RepeatWrapping
  tex.minFilter = LinearFilter
  tex.magFilter = LinearFilter
  tex.needsUpdate = true
  return tex
}
const SAILCLOTH_MAP = makeSailcloth()

/** Matte warm sailcloth, lit on both faces and softly by the sky. A whisper of
 *  warm emissive stands in for light transmitting through backlit canvas, so the
 *  sails glow softly against the low sun the way the mockup's do rather than
 *  going flat-grey in their own shadow. */
const canvas = (): MeshStandardMaterial =>
  new MeshStandardMaterial({
    color: new Color(P.sailcloth),
    roughness: 0.82,
    metalness: 0,
    map: SAILCLOTH_MAP,
    emissive: new Color(0x3a2c1a),
    emissiveIntensity: 0.45,
    envMapIntensity: B.sailEnvIntensity,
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
 */
const curvedSail = (
  tack: P3,
  head: P3,
  clew: P3,
  segments: number,
  camberMax: number,
  bulgeSign: number,
  roachMax = 0,
): BufferGeometry => {
  const grid: P3[][] = []
  for (let i = 0; i <= segments; i++) {
    const s = i / segments // 0 at the foot, 1 at the head
    const luffPt = lerp3(tack, head, s)
    // Roach: bow the leech aft (away from the straight clew->head line) with a
    // profile that peaks in the upper third and vanishes at clew and head, the
    // way a real mainsail's battened leech curves out past the rhumb line. The
    // offset runs along the foot direction (tack->clew) so it pushes the trailing
    // edge aft in the sail's own plane.
    const leechBase = lerp3(clew, head, s)
    const footDir: P3 = [clew[0] - tack[0], clew[1] - tack[1], clew[2] - tack[2]]
    const footLen = Math.hypot(footDir[0], footDir[1], footDir[2]) || 1
    const roach = roachMax * Math.sin(Math.PI * s) * (0.6 + 0.4 * s) // upper-biased
    const leechPt: P3 = [
      leechBase[0] + (footDir[0] / footLen) * roach,
      leechBase[1] + (footDir[1] / footLen) * roach,
      leechBase[2] + (footDir[2] / footLen) * roach,
    ]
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
  const uvs: number[] = []
  const uv = (i: number, j: number): [number, number] => [j / segments, i / segments]
  for (let i = 0; i < segments; i++) {
    for (let j = 0; j < segments; j++) {
      const a = grid[i][j]
      const b = grid[i][j + 1]
      const c = grid[i + 1][j]
      const d = grid[i + 1][j + 1]
      positions.push(...a, ...b, ...c, ...b, ...d, ...c)
      uvs.push(...uv(i, j), ...uv(i, j + 1), ...uv(i + 1, j), ...uv(i, j + 1), ...uv(i + 1, j + 1), ...uv(i + 1, j))
    }
  }

  const geo = new BufferGeometry()
  geo.setAttribute('position', new BufferAttribute(new Float32Array(positions), 3))
  geo.setAttribute('uv', new BufferAttribute(new Float32Array(uvs), 2))
  geo.computeVertexNormals()
  return geo
}

// --- Hull lofting ---------------------------------------------------------
//
// Cross-section stations bow(-Z) -> stern(+Z). Each carries the deck half-beam
// + sheer height (the rail), the half-beam down at the waterline, and the keel
// (centerline) depth. The deck is wider than the waterline (flare), which gives
// the topside a subtle outward curve that catches the overhead sky. The sheer
// sweeps: high at the bow, dipping amidships, lifting again aft.

type Rail = { readonly hb: number; readonly y: number }

type Station = readonly [number, number, number, number, number]

/** The hull's control stations, bow(-Z) -> stern(+Z); resampled below. */
const CONTROL_STATIONS: ReadonlyArray<Station> = [
  [-3.6, 0.05, 0.03, 1.0, -0.05], // raked stem
  [-2.9, 0.46, 0.4, 0.84, -0.4],
  [-2.0, 0.86, 0.8, 0.75, -0.66],
  [-1.0, 1.14, 1.07, 0.7, -0.82],
  [-0.1, 1.25, 1.18, 0.69, -0.86], // max beam, deepest canoe body
  [0.9, 1.21, 1.12, 0.71, -0.8],
  [1.9, 1.04, 0.94, 0.77, -0.6],
  [2.7, 0.82, 0.71, 0.83, -0.38],
  [3.3, 0.66, 0.55, 0.87, -0.22], // transom
]

/** Centripetal-ish Catmull-Rom on one component across the control stations. */
const catmull = (p0: number, p1: number, p2: number, p3: number, f: number): number => {
  const f2 = f * f
  const f3 = f2 * f
  return 0.5 * (2 * p1 + (-p0 + p2) * f + (2 * p0 - 5 * p1 + 4 * p2 - p3) * f2 + (-p0 + 3 * p1 - 3 * p2 + p3) * f3)
}

/**
 * Resample the control stations to a denser, spline-smooth set so the lofted
 * hull reads as a fair curved surface rather than a faceted nine-segment shell.
 * Each of the five components is Catmull-Rom interpolated; the endpoints
 * (raked stem, transom) are preserved exactly so the closing geometry still
 * lands on them. `subdivisions` new samples between each original pair.
 */
const resampleStations = (control: ReadonlyArray<Station>, subdivisions: number): Station[] => {
  const n = control.length
  const at = (i: number): Station => control[Math.max(0, Math.min(n - 1, i))]
  const out: Station[] = []
  for (let i = 0; i < n - 1; i++) {
    const p0 = at(i - 1)
    const p1 = at(i)
    const p2 = at(i + 1)
    const p3 = at(i + 2)
    for (let s = 0; s < subdivisions; s++) {
      const f = s / subdivisions
      out.push([
        catmull(p0[0], p1[0], p2[0], p3[0], f),
        catmull(p0[1], p1[1], p2[1], p3[1], f),
        catmull(p0[2], p1[2], p2[2], p3[2], f),
        catmull(p0[3], p1[3], p2[3], p3[3], f),
        catmull(p0[4], p1[4], p2[4], p3[4], f),
      ])
    }
  }
  out.push(control[n - 1]) // exact transom
  return out
}

/** [z, deckHalfBeam, waterHalfBeam, sheerY, keelY] per station (spline-faired). */
const STATIONS: ReadonlyArray<Station> = resampleStations(CONTROL_STATIONS, 5)
const N = STATIONS.length

/**
 * Deck half-beam and sheer height at an arbitrary fore-aft position, lerped
 * between the faired stations. Used to seat deck furniture (stanchions, pulpit,
 * cleats) on the rail so they ride the real curve of the hull, not a guess.
 */
const railAtZ = (z: number): { hb: number; y: number } => {
  for (let i = 0; i < N - 1; i++) {
    const a = STATIONS[i]
    const b = STATIONS[i + 1]
    if (z >= a[0] && z <= b[0]) {
      const t = (z - a[0]) / (b[0] - a[0])
      return { hb: a[1] + (b[1] - a[1]) * t, y: a[3] + (b[3] - a[3]) * t }
    }
  }
  const e = STATIONS[z < STATIONS[0][0] ? 0 : N - 1]
  return { hb: e[1], y: e[3] }
}

/** Boot-stripe band: a thin dark ribbon straddling the waterline (y=0). */
const BOOT_TOP = 0.1
const BOOT_BOT = -0.05

const railSheer = (s: (typeof STATIONS)[number]): Rail => ({ hb: s[1], y: s[3] })
const railBootTop = (s: (typeof STATIONS)[number]): Rail => ({ hb: s[2], y: BOOT_TOP })
const railBootBot = (s: (typeof STATIONS)[number]): Rail => ({ hb: s[2], y: BOOT_BOT })
const railKeel = (s: (typeof STATIONS)[number]): Rail => ({ hb: 0, y: s[4] })

/**
 * Skin a hull band between two longitudinal rails as an indexed strip on BOTH
 * sides of the centerline. Vertices are shared station-to-station so
 * computeVertexNormals smooths the surface along its length (no facets running
 * fore-and-aft). One mesh per band lets each carry its own paint, and the hard
 * edge between bands is exactly the crisp boot-stripe line we want.
 */
const loftBand = (top: (s: (typeof STATIONS)[number]) => Rail, bot: (s: (typeof STATIONS)[number]) => Rail): BufferGeometry => {
  const pos: number[] = []
  const pushRow = (rail: (s: (typeof STATIONS)[number]) => Rail, side: number): void => {
    for (let i = 0; i < N; i++) {
      const r = rail(STATIONS[i])
      pos.push(side * r.hb, r.y, STATIONS[i][0])
    }
  }
  // Rows: 0=stbd top, 1=stbd bot, 2=port top, 3=port bot.
  pushRow(top, 1)
  pushRow(bot, 1)
  pushRow(top, -1)
  pushRow(bot, -1)

  const idx: number[] = []
  const quad = (t0: number, t1: number, b0: number, b1: number): void => {
    idx.push(t0, b0, t1, t1, b0, b1)
  }
  for (let i = 0; i < N - 1; i++) {
    quad(i, i + 1, N + i, N + i + 1) // starboard
    quad(2 * N + i, 2 * N + i + 1, 3 * N + i, 3 * N + i + 1) // port
  }

  const geo = new BufferGeometry()
  geo.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3))
  geo.setIndex(idx)
  geo.computeVertexNormals()
  return geo
}

/** The teak side decks: a ruled surface across the beam from rail to rail. */
const deckSurface = (): BufferGeometry => {
  const pos: number[] = []
  for (let i = 0; i < N; i++) pos.push(STATIONS[i][1], STATIONS[i][3], STATIONS[i][0]) // stbd sheer
  for (let i = 0; i < N; i++) pos.push(-STATIONS[i][1], STATIONS[i][3], STATIONS[i][0]) // port sheer
  const idx: number[] = []
  for (let i = 0; i < N - 1; i++) {
    idx.push(i, N + i, i + 1, i + 1, N + i, N + i + 1)
  }
  const geo = new BufferGeometry()
  geo.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3))
  geo.setIndex(idx)
  geo.computeVertexNormals()
  return geo
}

/** Close the transom: white above the boot, a dark wedge to the keel below. */
const transom = (): { white: BufferGeometry; bottom: BufferGeometry } => {
  const s = STATIONS[N - 1]
  const sheer = railSheer(s)
  const bb = railBootBot(s)
  const keel = railKeel(s)
  const white = new BufferGeometry()
  white.setAttribute(
    'position',
    new BufferAttribute(
      new Float32Array([
        -sheer.hb, sheer.y, s[0], sheer.hb, sheer.y, s[0], sheer.hb, bb.y, s[0],
        -sheer.hb, sheer.y, s[0], sheer.hb, bb.y, s[0], -sheer.hb, bb.y, s[0],
      ]),
      3,
    ),
  )
  white.computeVertexNormals()
  const bottom = new BufferGeometry()
  bottom.setAttribute(
    'position',
    new BufferAttribute(new Float32Array([-bb.hb, bb.y, s[0], bb.hb, bb.y, s[0], keel.hb, keel.y, s[0]]), 3),
  )
  bottom.computeVertexNormals()
  return { white, bottom }
}

/** A thin stay/cylinder spanning two local points. */
const stay = (from: P3, to: P3, mat: MeshStandardMaterial): Mesh => {
  const a = new Vector3(from[0], from[1], from[2])
  const b = new Vector3(to[0], to[1], to[2])
  const dir = new Vector3().subVectors(b, a)
  const len = dir.length()
  const mesh = new Mesh(new CylinderGeometry(0.012, 0.012, len, 5), mat)
  mesh.position.copy(a).addScaledVector(dir, 0.5)
  mesh.quaternion.setFromUnitVectors(new Vector3(0, 1, 0), dir.normalize())
  return mesh
}

/**
 * Build the boat and return the live rig handles. Every contract node (hull,
 * mast, mastheadMount, boom, jib, rudder) is .name'd so validateRig(root)
 * passes; `hull` is a Group gathering every static part (topsides, deck,
 * cabin, keel, ...).
 */
export const createProceduralSloop = (): BoatRig => {
  const root = new Group()
  const yaw = new Group()
  const heel = new Group()
  root.add(yaw)
  yaw.add(heel)
  const telltaleGeometry = new BoxGeometry(0.03, 0.05, 0.42)
  const telltaleMaterials = {
    port: new MeshBasicMaterial({ color: new Color(P.portRed), side: DoubleSide }),
    starboard: new MeshBasicMaterial({ color: new Color(P.starboardGreen), side: DoubleSide }),
  }

  // --- Hull: white topsides + boot stripe + dark bottom, sharing one named group. ---
  const hull = new Group()
  hull.name = 'hull'
  heel.add(hull)

  hull.add(new Mesh(loftBand(railSheer, railBootTop), brightwork())) // mahogany topsides
  hull.add(new Mesh(loftBand(railBootTop, railBootBot), painted(P.bootCream, 0.5))) // cream boot stripe
  hull.add(new Mesh(loftBand(railBootBot, railKeel), paint(P.bottomPaint))) // antifoul
  const t = transom()
  hull.add(new Mesh(t.white, brightwork()))
  hull.add(new Mesh(t.bottom, paint(P.bottomPaint)))
  hull.add(new Mesh(deckSurface(), painted(P.creamDeck, 0.6)))

  // Toe rail: a low varnished mahogany lip standing just inboard of the sheer.
  hull.add(
    new Mesh(
      loftBand(
        (s) => ({ hb: s[1] - 0.015, y: s[3] + 0.08 }),
        (s) => ({ hb: s[1], y: s[3] }),
      ),
      brightwork(),
    ),
  )

  // Cove stripe: a thin cream accent line scribed along the upper topsides, just
  // below the sheer — the classic detail that gives a varnished hull its sheer-
  // line "lift". A narrow ruled band riding the faired stations.
  hull.add(
    new Mesh(
      loftBand(
        (s) => ({ hb: s[1] * 0.985, y: s[3] - 0.13 }),
        (s) => ({ hb: s[1] * 0.985, y: s[3] - 0.17 }),
      ),
      painted(P.bootCream, 0.45),
    ),
  )

  // --- Deck furniture: lifelines + a bow pulpit, so the deck edge reads as a
  //     real boat's perimeter rather than a bare gunwale. Thin tube (stay) parts
  //     parented to the hull group so they heel with everything else. ---
  const STANCHION_H = 0.46
  const railZs = [-2.7, -1.85, -1.0, -0.15, 0.7, 1.55]
  for (const side of [-1, 1] as const) {
    let prevTop: P3 | null = null
    for (const z of railZs) {
      const r = railAtZ(z)
      const x = side * (r.hb - 0.03)
      const base: P3 = [x, r.y, z]
      const top: P3 = [x, r.y + STANCHION_H, z]
      hull.add(stay(base, top, sparGrey())) // stanchion post
      if (prevTop) hull.add(stay(prevTop, top, wire())) // upper lifeline
      prevTop = top
    }
    // Lower lifeline run, half height, for a second wire like the real thing.
    let prevMid: P3 | null = null
    for (const z of railZs) {
      const r = railAtZ(z)
      const mid: P3 = [side * (r.hb - 0.03), r.y + STANCHION_H * 0.5, z]
      if (prevMid) hull.add(stay(prevMid, mid, wire()))
      prevMid = mid
    }
  }

  // Bow pulpit: a tubular rail wrapping the stem, the forward stanchions sweeping
  // up and in to an apex over the bow.
  {
    const z0 = -2.7
    const r0 = railAtZ(z0)
    const apex: P3 = [0, r0.y + STANCHION_H + 0.04, -3.5]
    for (const side of [-1, 1] as const) {
      const footTop: P3 = [side * (r0.hb - 0.03), r0.y + STANCHION_H, z0]
      hull.add(stay(footTop, apex, sparGrey())) // pulpit rail to the apex
    }
  }

  // A pair of mooring cleats on the foredeck.
  for (const side of [-1, 1] as const) {
    const cleat = new Mesh(new BoxGeometry(0.07, 0.05, 0.22), sparGrey())
    const r = railAtZ(-2.2)
    cleat.position.set(side * (r.hb - 0.18), r.y + 0.03, -2.2)
    hull.add(cleat)
  }

  // Cabin trunk forward of the cockpit, with a smoked window band.
  const cabin = new Mesh(new BoxGeometry(1.15, 0.34, 2.4), painted(P.cabinCream))
  cabin.position.set(0, 0.9, -0.6)
  hull.add(cabin)
  const windows = new Mesh(new BoxGeometry(1.17, 0.13, 1.7), glass())
  windows.position.set(0, 0.95, -0.6)
  hull.add(windows)

  // Cockpit: a varnished coaming framing a dark recessed well aft.
  const coaming = new Mesh(new BoxGeometry(1.08, 0.1, 1.95), brightwork())
  coaming.position.set(0, 0.75, 1.5)
  hull.add(coaming)
  const well = new Mesh(new BoxGeometry(0.9, 0.26, 1.75), paint(P.tar))
  well.position.set(0, 0.66, 1.5)
  hull.add(well)

  // Primary winches on the cockpit coaming, where the sheets would lead.
  for (const side of [-1, 1] as const) {
    const winch = new Mesh(new CylinderGeometry(0.075, 0.09, 0.12, 12), sparGrey())
    winch.position.set(side * 0.62, 0.84, 0.95)
    hull.add(winch)
  }

  // A helmsman at the tiller: a simple seated figure for life and scale, in a
  // muted oilskin so it reads as a person without competing with the boat. Kept
  // low-detail (torso + shoulders + head) — at the chase distance that is all
  // that registers, and anything finer would read as clutter. Sits in the well,
  // aft by the tiller, parented to the hull so it heels with the boat.
  {
    const skin = paint(0x9c7a55, 0.7) // weathered tan
    const oilskin = painted(0x46535a, 0.6) // muted slate foul-weather top
    const helm = new Group()
    const torso = new Mesh(new CylinderGeometry(0.16, 0.22, 0.5, 10), oilskin)
    torso.position.set(0, 0.3, 0)
    const shoulders = new Mesh(new SphereGeometry(0.21, 10, 8), oilskin)
    shoulders.scale.set(1, 0.55, 0.7)
    shoulders.position.set(0, 0.55, 0)
    const head = new Mesh(new SphereGeometry(0.1, 12, 10), skin)
    head.position.set(0, 0.72, 0.02)
    helm.add(torso, shoulders, head)
    helm.position.set(0.32, 0.74, 1.95) // seated to one side, by the tiller
    hull.add(helm)
  }

  // Keel fin + ballast bulb under the canoe body (mostly below the waterline,
  // but they carry the silhouette and matter the moment the camera dips).
  const keel = new Mesh(new BoxGeometry(0.16, 1.5, 1.5), paint(P.tar))
  keel.position.set(0, -1.05, 0.2)
  hull.add(keel)
  const bulb = new Mesh(new BoxGeometry(0.3, 0.26, 1.4), paint(P.tar))
  bulb.position.set(0, -1.8, 0.2)
  hull.add(bulb)

  // --- Mast: tall wood spar stepped a touch forward of center. ---
  const mastHeight = 10
  const mastBaseY = 0.55
  const mastZ = -0.5
  const mast = new Mesh(new CylinderGeometry(0.075, 0.095, mastHeight, 12), sparWood())
  mast.name = 'mast'
  mast.position.set(0, mastBaseY + mastHeight / 2, mastZ)
  heel.add(mast)
  const mastTopY = mastBaseY + mastHeight
  const mastheadMount = new Group()
  mastheadMount.name = 'mastheadMount'
  mastheadMount.position.set(0, mastTopY, mastZ)
  heel.add(mastheadMount)

  // --- Standing rigging: fore/back stay + cap shrouds to the masthead/hounds.
  //     Static (fixed to the hull), so parented to heel, not the boom. ---
  heel.add(stay([0, 1.0, -3.5], [0, 8.2, mastZ], wire())) // forestay (to the hounds)
  heel.add(stay([0, 0.86, 3.2], [0, mastTopY - 0.1, mastZ], wire())) // backstay
  // Spreaders: short struts at mid-mast that push the cap shrouds outboard, so
  // the rig reads as a real stayed mast rather than bare wires to the masthead.
  // The shrouds break over the spreader tips on their way down to the chainplates.
  const spreaderY = mastBaseY + mastHeight * 0.55
  const spreaderTip = 0.9
  const spreader = (sign: number): Mesh => {
    const m = new Mesh(new CylinderGeometry(0.028, 0.034, spreaderTip, 6), sparWood())
    m.rotation.z = Math.PI / 2
    m.position.set((sign * spreaderTip) / 2, spreaderY, mastZ)
    return m
  }
  heel.add(spreader(1), spreader(-1))
  heel.add(stay([-1.18, 0.72, mastZ], [-spreaderTip, spreaderY, mastZ], wire())) // port lower shroud
  heel.add(stay([-spreaderTip, spreaderY, mastZ], [0, mastTopY - 0.1, mastZ], wire())) // port cap (over spreader)
  heel.add(stay([1.18, 0.72, mastZ], [spreaderTip, spreaderY, mastZ], wire())) // stbd lower shroud
  heel.add(stay([spreaderTip, spreaderY, mastZ], [0, mastTopY - 0.1, mastZ], wire())) // stbd cap (over spreader)
  // Halyards: a couple of lines run close down the after face of the mast and
  // make off at the gooseneck, so the spar isn't a bare pole.
  heel.add(stay([0.06, mastTopY - 0.15, mastZ + 0.09], [0.06, 1.35, mastZ + 0.09], wire()))
  heel.add(stay([-0.05, 8.1, mastZ + 0.09], [-0.05, 1.35, mastZ + 0.09], wire()))

  // --- Boom + mainsail: a pivot at the gooseneck. Children extend AFT (+Z) so
  //     boom.rotation.y = 0 puts the boom straight astern. ---
  const boom = new Group()
  boom.name = 'boom'
  const gooseneck = { x: 0, y: 1.3, z: mastZ }
  boom.position.set(gooseneck.x, gooseneck.y, gooseneck.z)

  const boomLength = 3.6
  const boomSpar = new Mesh(new CylinderGeometry(0.05, 0.05, boomLength, 8), sparWood())
  boomSpar.rotation.x = Math.PI / 2
  boomSpar.position.set(0, 0, boomLength / 2)
  boom.add(boomSpar)

  // Mainsheet tackle hanging from the aft boom: a block and falls dropping toward
  // the cockpit. A child of the boom, so it swings with the trimmed boom.
  {
    const block = new Mesh(new BoxGeometry(0.07, 0.13, 0.05), sparGrey())
    block.position.set(0, -0.16, boomLength * 0.82)
    boom.add(block)
    boom.add(stay([0.03, -0.12, boomLength * 0.82], [0.03, -1.0, boomLength * 0.82], wire()))
    boom.add(stay([-0.03, -0.12, boomLength * 0.82], [-0.03, -1.0, boomLength * 0.82], wire()))
  }

  // Mainsail corners are LOCAL to the boom pivot:
  //   tack at the gooseneck (0,0,0), head up the mast, clew at the boom end.
  const mainLuff = mastTopY - gooseneck.y - 0.3
  // Fuller draft (0.85) and a battened roach (0.55 m) so the main reads as curved,
  // powered-up canvas with the leech bowed aft past the straight line — a real
  // mainsail, not a flat triangle.
  const mainsail = new Mesh(curvedSail([0, 0, 0], [0, mainLuff, 0], [0, 0, boomLength], 12, 0.85, 1, 0.55), canvas())
  mainsail.name = 'mainsail'
  boom.add(mainsail)
  // Port-tack twin with the draft baked to −X. The renderer swaps visibility
  // instead of mirroring with scale.x = −1: a negatively scaled mesh renders
  // inside-out (inverted winding + normals), which lit the canvas by nothing
  // but its faint emissive — the "sails turn black on port tack" bug.
  const mainsailPort = new Mesh(curvedSail([0, 0, 0], [0, mainLuff, 0], [0, 0, boomLength], 12, 0.85, -1, 0.55), canvas())
  mainsailPort.name = 'mainsailPort'
  mainsailPort.visible = false
  boom.add(mainsailPort)
  // Paired yarns up the main's luff, one on each physical face.
  boom.add(
    ...telltalePair(telltaleGeometry, telltaleMaterials, 'main', 2.4, 0.55, 0.3),
    ...telltalePair(telltaleGeometry, telltaleMaterials, 'main', 4.3, 0.55, 1.4),
    ...telltalePair(telltaleGeometry, telltaleMaterials, 'main', 6.1, 0.55, 2.7),
  )
  heel.add(boom)

  // --- Jib: a pivot near the bow; child foresail from the forestay back/up. ---
  const jib = new Group()
  jib.name = 'jib'
  jib.position.set(0, 0.9, -2.9)
  // A large overlapping genoa (mockup headsail): a tall luff and a long foot
  // whose clew sweeps aft past the mast, the way a real genoa overlaps the main.
  const jibLuff = 7.8
  const jibFoot = 3.4
  // A touch fuller (0.58) with a slight leech curve (0.18 m) so the genoa bellies
  // like a drawing headsail alongside the main.
  const jibSail = new Mesh(curvedSail([0, 0, 0], [0, jibLuff, 0], [0, 0.5, jibFoot], 12, 0.58, 1, 0.18), canvas())
  jibSail.name = 'jibSail'
  jib.add(jibSail)
  const jibSailPort = new Mesh(curvedSail([0, 0, 0], [0, jibLuff, 0], [0, 0.5, jibFoot], 12, 0.58, -1, 0.18), canvas())
  jibSailPort.name = 'jibSailPort'
  jibSailPort.visible = false
  jib.add(jibSailPort)
  // Paired yarns up the genoa's luff.
  jib.add(
    ...telltalePair(telltaleGeometry, telltaleMaterials, 'jib', 2.2, 0.5, 0.8),
    ...telltalePair(telltaleGeometry, telltaleMaterials, 'jib', 3.9, 0.5, 2.1),
  )
  heel.add(jib)

  // --- Rudder: a pivot at the stern, at/below the waterline; blade hangs down,
  //     and a varnished tiller rises from the same stock and reaches forward into
  //     the cockpit. Because the tiller is a child of this pivot it shares the
  //     blade's rotation.y, but it extends FORWARD (-Z) while the blade extends
  //     AFT (+Z) — so it always swings to the OPPOSITE side of the turn (push the
  //     tiller to port to bear away to starboard), which is the whole point of a
  //     tiller and exactly what we want a learner to see. No extra sign math: the
  //     geometry's fore/aft placement does it. ---
  const rudder = new Group()
  rudder.name = 'rudder'
  rudder.position.set(0, -0.2, 3.2)
  const rudderBlade = new Mesh(new BoxGeometry(0.05, 1.3, 0.5), paint(P.tar))
  rudderBlade.position.set(0, -0.65, 0.1)
  rudder.add(rudderBlade)
  // Tiller: a thin teak arm from the rudder head forward to about the cockpit,
  // at deck height (rudder pivot is at y=-0.2, so local y≈0.85 ⇒ world y≈0.65).
  const tiller = new Mesh(new BoxGeometry(0.06, 0.06, 1.5), brightwork())
  tiller.name = 'tiller'
  tiller.position.set(0, 0.85, -0.75)
  rudder.add(tiller)
  // Tiller extension: a thin hiking stick angling up and inboard from the tiller's
  // forward end toward the helmsman's hand. A child of the rudder, so it swings
  // with the helm like the tiller it sits on.
  rudder.add(stay([0, 0.88, -1.45], [0.28, 1.12, -1.2], sparWood()))
  heel.add(rudder)

  return { root, yaw, heel, mastheadMount, boom, jib, rudder, mainsail, jibSail, mainsailPort, jibSailPort }
}
