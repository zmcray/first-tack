import { BoxGeometry, CylinderGeometry, Group, Mesh } from 'three'
import type { BoxGeometry as BoxGeometryType, MeshBasicMaterial } from 'three'
import { RENDER_PARAMS } from '../renderParams'
import { strut, type P3 } from './geometry'
import { brightwork, canvas, paint, sparGrey, sparWood, telltalePair, wire } from './materials'
import { curvedSail } from './sails'

const P = RENDER_PARAMS.palette

/**
 * The rig: the spars, the wires that hold them up, and the pivots the sim
 * swings. Dimensions are exported because the deck, the camera presets and the
 * wind layer all need to agree on where the masthead and the gooseneck are.
 */
export const MAST_HEIGHT = 10
export const MAST_BASE_Y = 0.55
export const MAST_Z = -0.5
export const MAST_TOP_Y = MAST_BASE_Y + MAST_HEIGHT
export const GOOSENECK: P3 = [0, 1.3, MAST_Z]
export const BOOM_LENGTH = 3.6

/** Telltale materials, shared by every yarn on the boat. */
export interface TelltaleMaterials {
  readonly port: MeshBasicMaterial
  readonly starboard: MeshBasicMaterial
}

/** The mast spar plus the masthead attachment reference. */
export const buildMast = (): { readonly mast: Mesh; readonly mastheadMount: Group } => {
  const mast = new Mesh(new CylinderGeometry(0.075, 0.095, MAST_HEIGHT, 12), sparWood())
  mast.name = 'mast'
  mast.position.set(0, MAST_BASE_Y + MAST_HEIGHT / 2, MAST_Z)

  const mastheadMount = new Group()
  mastheadMount.name = 'mastheadMount'
  mastheadMount.position.set(0, MAST_TOP_Y, MAST_Z)

  return { mast, mastheadMount }
}

/**
 * Standing rigging: fore/back stay, spreaders and cap shrouds. Static relative
 * to the hull, so the caller parents it to the heel group, not the boom. The
 * spreaders are what make the rig read as a real stayed mast rather than bare
 * wires to the masthead — the shrouds break over their tips on the way down to
 * the chainplates.
 */
export const buildStandingRigging = (): Group => {
  const g = new Group()
  g.add(strut([0, 1.0, -3.5], [0, 8.2, MAST_Z], wire())) // forestay (to the hounds)
  g.add(strut([0, 0.86, 3.2], [0, MAST_TOP_Y - 0.1, MAST_Z], wire())) // backstay

  const spreaderY = MAST_BASE_Y + MAST_HEIGHT * 0.55
  const spreaderTip = 0.9
  const spreader = (sign: number): Mesh => {
    const m = new Mesh(new CylinderGeometry(0.028, 0.034, spreaderTip, 6), sparWood())
    m.rotation.z = Math.PI / 2
    m.position.set((sign * spreaderTip) / 2, spreaderY, MAST_Z)
    return m
  }
  g.add(spreader(1), spreader(-1))
  for (const side of [-1, 1] as const) {
    g.add(strut([side * 1.18, 0.72, MAST_Z], [side * spreaderTip, spreaderY, MAST_Z], wire())) // lower
    g.add(strut([side * spreaderTip, spreaderY, MAST_Z], [0, MAST_TOP_Y - 0.1, MAST_Z], wire())) // cap
  }

  // Halyards run close down the after face of the mast and make off at the
  // gooseneck, so the spar isn't a bare pole.
  g.add(strut([0.06, MAST_TOP_Y - 0.15, MAST_Z + 0.09], [0.06, 1.35, MAST_Z + 0.09], wire()))
  g.add(strut([-0.05, 8.1, MAST_Z + 0.09], [-0.05, 1.35, MAST_Z + 0.09], wire()))
  return g
}

/**
 * Boom + mainsail on a pivot at the gooseneck. Children extend AFT (+Z) so
 * boom.rotation.y = 0 puts the boom straight astern, and a +rotation.y sends
 * the aft end to starboard — matching the sim's signed rig pose exactly.
 */
export const buildMainRig = (
  telltaleGeometry: BoxGeometryType,
  telltaleMaterials: TelltaleMaterials,
): { readonly boom: Group; readonly mainsail: Mesh; readonly mainsailPort: Mesh } => {
  const boom = new Group()
  boom.name = 'boom'
  boom.position.set(GOOSENECK[0], GOOSENECK[1], GOOSENECK[2])

  const boomSpar = new Mesh(new CylinderGeometry(0.05, 0.05, BOOM_LENGTH, 8), sparWood())
  boomSpar.rotation.x = Math.PI / 2
  boomSpar.position.set(0, 0, BOOM_LENGTH / 2)
  boom.add(boomSpar)

  // Mainsheet tackle hanging from the aft boom: a block and falls dropping
  // toward the cockpit. A child of the boom, so it swings with the trim.
  const block = new Mesh(new BoxGeometry(0.07, 0.13, 0.05), sparGrey())
  block.position.set(0, -0.16, BOOM_LENGTH * 0.82)
  boom.add(block)
  boom.add(strut([0.03, -0.12, BOOM_LENGTH * 0.82], [0.03, -1.0, BOOM_LENGTH * 0.82], wire()))
  boom.add(strut([-0.03, -0.12, BOOM_LENGTH * 0.82], [-0.03, -1.0, BOOM_LENGTH * 0.82], wire()))

  // Mainsail corners are LOCAL to the boom pivot: tack at the gooseneck, head
  // up the mast, clew at the boom end. A battened roach bows the leech aft past
  // the straight line, the way a real mainsail does.
  const luff = MAST_TOP_Y - GOOSENECK[1] - 0.3
  const mainsail = new Mesh(curvedSail([0, 0, 0], [0, luff, 0], [0, 0, BOOM_LENGTH], 12, 0.85, 1, 0.55), canvas())
  mainsail.name = 'mainsail'
  boom.add(mainsail)
  // Port-tack twin with the draft baked to -X. The renderer swaps visibility
  // instead of mirroring with scale.x = -1: a negatively scaled mesh renders
  // inside-out (inverted winding + normals), which lit the canvas by nothing
  // but its faint emissive — the "sails turn black on port tack" bug.
  const mainsailPort = new Mesh(
    curvedSail([0, 0, 0], [0, luff, 0], [0, 0, BOOM_LENGTH], 12, 0.85, -1, 0.55),
    canvas(),
  )
  mainsailPort.name = 'mainsailPort'
  mainsailPort.visible = false
  boom.add(mainsailPort)

  boom.add(
    ...telltalePair(telltaleGeometry, telltaleMaterials, 'main', 2.4, 0.55, 0.3),
    ...telltalePair(telltaleGeometry, telltaleMaterials, 'main', 4.3, 0.55, 1.4),
    ...telltalePair(telltaleGeometry, telltaleMaterials, 'main', 6.1, 0.55, 2.7),
  )
  return { boom, mainsail, mainsailPort }
}

/**
 * A large overlapping genoa on a pivot near the bow: a tall luff and a long
 * foot whose clew sweeps aft past the mast, the way a real genoa overlaps.
 */
export const buildJibRig = (
  telltaleGeometry: BoxGeometryType,
  telltaleMaterials: TelltaleMaterials,
): { readonly jib: Group; readonly jibSail: Mesh; readonly jibSailPort: Mesh } => {
  const jib = new Group()
  jib.name = 'jib'
  jib.position.set(0, 0.9, -2.9)

  const luff = 7.8
  const foot = 3.4
  const jibSail = new Mesh(curvedSail([0, 0, 0], [0, luff, 0], [0, 0.5, foot], 12, 0.58, 1, 0.18), canvas())
  jibSail.name = 'jibSail'
  jib.add(jibSail)
  const jibSailPort = new Mesh(curvedSail([0, 0, 0], [0, luff, 0], [0, 0.5, foot], 12, 0.58, -1, 0.18), canvas())
  jibSailPort.name = 'jibSailPort'
  jibSailPort.visible = false
  jib.add(jibSailPort)

  jib.add(
    ...telltalePair(telltaleGeometry, telltaleMaterials, 'jib', 2.2, 0.5, 0.8),
    ...telltalePair(telltaleGeometry, telltaleMaterials, 'jib', 3.9, 0.5, 2.1),
  )
  return { jib, jibSail, jibSailPort }
}

/**
 * Rudder pivot at the stern; the blade hangs down and a varnished tiller rises
 * from the same stock and reaches forward into the cockpit. Because the tiller
 * is a child of this pivot it shares the blade's rotation.y, but it extends
 * FORWARD (-Z) while the blade extends AFT (+Z) — so it always swings to the
 * OPPOSITE side of the turn (push the tiller to port to bear away to starboard),
 * which is the whole point of a tiller and exactly what a learner should see.
 * No extra sign math: the geometry's fore/aft placement does it.
 */
export const buildRudder = (): Group => {
  const rudder = new Group()
  rudder.name = 'rudder'
  rudder.position.set(0, -0.2, 3.2)

  const blade = new Mesh(new BoxGeometry(0.05, 1.3, 0.5), paint(P.tar))
  blade.position.set(0, -0.65, 0.1)
  rudder.add(blade)

  const tiller = new Mesh(new BoxGeometry(0.06, 0.06, 1.5), brightwork())
  tiller.name = 'tiller'
  tiller.position.set(0, 0.85, -0.75)
  rudder.add(tiller)

  // Tiller extension: a thin hiking stick angling up and inboard from the
  // tiller's forward end toward the helmsman's hand.
  rudder.add(strut([0, 0.88, -1.45], [0.28, 1.12, -1.2], sparWood()))
  return rudder
}
