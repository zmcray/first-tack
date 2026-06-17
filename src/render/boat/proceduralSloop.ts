import {
  BoxGeometry,
  BufferAttribute,
  BufferGeometry,
  Color,
  CylinderGeometry,
  DoubleSide,
  Group,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  Vector3,
} from 'three'
import { RENDER_PARAMS } from '../renderParams'
import type { BoatRig } from './rigContract'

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

/**
 * A small coral telltale streamer, set just proud of a sail's windward face so
 * it reads from the chase camera. Unlit (MeshBasic) so it pops as a wind cue,
 * the way the mockup's pink sail telltales do. Long axis runs aft (+Z) so it
 * streams with the airflow.
 */
const telltale = (x: number, y: number, z: number): Mesh => {
  const m = new Mesh(
    new BoxGeometry(0.03, 0.05, 0.42),
    new MeshBasicMaterial({ color: new Color(P.telltale), side: DoubleSide }),
  )
  m.position.set(x, y, z)
  // Named so the wind layer (MCR-169) can find and animate these from the sim
  // frame; they stay children of the boom/jib so they ride the sail.
  m.name = 'telltale'
  return m
}

/** Smoked cabin glazing ... low roughness so it catches a bright sky glint. */
const glass = (): MeshStandardMaterial =>
  new MeshStandardMaterial({
    color: new Color(P.window),
    roughness: 0.12,
    metalness: 0.3,
    envMapIntensity: 1.3,
  })

/** Matte warm sailcloth, lit on both faces and softly by the sky. */
const canvas = (): MeshStandardMaterial =>
  new MeshStandardMaterial({
    color: new Color(P.sailcloth),
    roughness: 0.82,
    metalness: 0,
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

// --- Hull lofting ---------------------------------------------------------
//
// Cross-section stations bow(-Z) -> stern(+Z). Each carries the deck half-beam
// + sheer height (the rail), the half-beam down at the waterline, and the keel
// (centerline) depth. The deck is wider than the waterline (flare), which gives
// the topside a subtle outward curve that catches the overhead sky. The sheer
// sweeps: high at the bow, dipping amidships, lifting again aft.

type Rail = { readonly hb: number; readonly y: number }

/** [z, deckHalfBeam, waterHalfBeam, sheerY, keelY] per station. */
const STATIONS: ReadonlyArray<readonly [number, number, number, number, number]> = [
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
const N = STATIONS.length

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
 * mast, boom, jib, rudder) is .name'd so validateRig(root) passes; `hull` is a
 * Group gathering every static part (topsides, deck, cabin, keel, ...).
 */
export const createProceduralSloop = (): BoatRig => {
  const root = new Group()
  const yaw = new Group()
  const heel = new Group()
  root.add(yaw)
  yaw.add(heel)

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

  // --- Standing rigging: fore/back stay + cap shrouds to the masthead/hounds.
  //     Static (fixed to the hull), so parented to heel, not the boom. ---
  heel.add(stay([0, 1.0, -3.5], [0, 8.2, mastZ], wire())) // forestay (to the hounds)
  heel.add(stay([0, 0.86, 3.2], [0, mastTopY - 0.1, mastZ], wire())) // backstay
  heel.add(stay([-1.18, 0.72, mastZ], [0, mastTopY - 0.1, mastZ], wire())) // port cap shroud
  heel.add(stay([1.18, 0.72, mastZ], [0, mastTopY - 0.1, mastZ], wire())) // stbd cap shroud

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

  // Mainsail corners are LOCAL to the boom pivot:
  //   tack at the gooseneck (0,0,0), head up the mast, clew at the boom end.
  const mainLuff = mastTopY - gooseneck.y - 0.3
  const mainsail = new Mesh(curvedSail([0, 0, 0], [0, mainLuff, 0], [0, 0, boomLength], 10, 0.7, 1), canvas())
  mainsail.name = 'mainsail'
  boom.add(mainsail)
  // Telltales up the main's luff (windward face, toward the chase camera).
  boom.add(telltale(-0.1, 2.4, 0.55), telltale(-0.1, 4.3, 0.55), telltale(-0.1, 6.1, 0.55))
  heel.add(boom)

  // --- Jib: a pivot near the bow; child foresail from the forestay back/up. ---
  const jib = new Group()
  jib.name = 'jib'
  jib.position.set(0, 0.9, -2.9)
  // A large overlapping genoa (mockup headsail): a tall luff and a long foot
  // whose clew sweeps aft past the mast, the way a real genoa overlaps the main.
  const jibLuff = 7.8
  const jibFoot = 3.4
  const jibSail = new Mesh(curvedSail([0, 0, 0], [0, jibLuff, 0], [0, 0.5, jibFoot], 10, 0.5, 1), canvas())
  jibSail.name = 'jibSail'
  jib.add(jibSail)
  // Telltales up the genoa's luff.
  jib.add(telltale(-0.1, 2.2, 0.5), telltale(-0.1, 3.9, 0.5))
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
  heel.add(rudder)

  return { root, yaw, heel, boom, jib, rudder, mainsail, jibSail }
}
