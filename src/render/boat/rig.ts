import { BoxGeometry, CylinderGeometry, Group, Mesh, Vector3 } from 'three'
import type { BoxGeometry as BoxGeometryType, MeshBasicMaterial } from 'three'
import { RENDER_PARAMS } from '../renderParams'
import { rope, strut, type P3 } from './geometry'
import { sparGrey, sparWood, telltalePair } from './materials'
import { cordage, rigging } from './fittings'
import { joineryMaterial, stainless } from './deck'
import { createSail, type Sail } from './sails'

const B = RENDER_PARAMS.boat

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

/** Stemhead fitting: where the forestay lands and the headsail tack shackles on. */
export const STEMHEAD: P3 = [0, 1.0, -3.5]
/** Hounds: where the forestay meets the mast, and the headsail head hoists to. */
export const HOUNDS: P3 = [0, 8.2, MAST_Z]

/**
 * Rake of the forestay from vertical. A headsail rotates about its own LUFF,
 * not about a vertical line — so the sheeting pivot has to be tilted onto the
 * stay before rotation.y means anything. Without this the head of the genoa
 * swings a metre to leeward every time the sheet is trimmed, tearing itself off
 * the wire it is supposed to be hanked to.
 */
export const FORESTAY_RAKE_RAD = Math.atan2(HOUNDS[2] - STEMHEAD[2], HOUNDS[1] - STEMHEAD[1])
export const FORESTAY_LENGTH = Math.hypot(HOUNDS[1] - STEMHEAD[1], HOUNDS[2] - STEMHEAD[2])

/** Telltale materials, shared by every yarn on the boat. */
export interface TelltaleMaterials {
  readonly port: MeshBasicMaterial
  readonly starboard: MeshBasicMaterial
}

/**
 * The mast: a tapered spar with a sail track down its after face, a masthead
 * crane, and the mast boot at the partners. The taper matters — a parallel pole
 * reads as scaffolding; every real spar is noticeably thinner at the top.
 */
export const buildMast = (): { readonly mast: Mesh; readonly mastheadMount: Group; readonly detail: Group } => {
  const mast = new Mesh(new CylinderGeometry(0.062, 0.098, MAST_HEIGHT, 16), sparWood())
  mast.name = 'mast'
  mast.position.set(0, MAST_BASE_Y + MAST_HEIGHT / 2, MAST_Z)
  // A spar section is a fore-and-aft ellipse, not a circle: deep enough to
  // resist bending, narrow across. It also gives the mast a bright edge and a
  // shaded one instead of a uniform tube.
  mast.scale.set(1, 1, 1.35)

  const mastheadMount = new Group()
  mastheadMount.name = 'mastheadMount'
  mastheadMount.position.set(0, MAST_TOP_Y, MAST_Z)

  const detail = new Group()
  const metal = rigging()

  // Sail track: the slot the mainsail luff slides run in, down the after face.
  const track = new Mesh(new BoxGeometry(0.03, MAST_HEIGHT - 0.5, 0.022), metal)
  track.position.set(0, MAST_BASE_Y + MAST_HEIGHT / 2, MAST_Z + 0.088)
  detail.add(track)

  // Masthead crane and sheave box.
  const crane = new Mesh(new BoxGeometry(0.075, 0.09, 0.3), metal)
  crane.position.set(0, MAST_TOP_Y - 0.02, MAST_Z + 0.06)
  detail.add(crane)
  const windex = new Mesh(new CylinderGeometry(0.006, 0.006, 0.34, 6), metal)
  windex.position.set(0, MAST_TOP_Y + 0.17, MAST_Z)
  detail.add(windex)

  // Mast boot at deck level, and the gooseneck fitting.
  const boot = new Mesh(new CylinderGeometry(0.13, 0.15, 0.11, 14), sparGrey())
  boot.position.set(0, MAST_BASE_Y + 0.16, MAST_Z)
  detail.add(boot)
  const gooseneckFitting = new Mesh(new BoxGeometry(0.09, 0.13, 0.1), metal)
  gooseneckFitting.position.set(0, GOOSENECK[1], MAST_Z + 0.11)
  detail.add(gooseneckFitting)

  return { mast, mastheadMount, detail }
}

/**
 * Standing rigging: fore/back stay, spreaders and cap shrouds. Static relative
 * to the hull, so the caller parents it to the heel group, not the boom. The
 * spreaders are what make the rig read as a real stayed mast rather than bare
 * wires to the masthead — the shrouds break over their tips on the way down to
 * the chainplates.
 *
 * Wire radius is a rendering decision, not a scale one. At 12 mm a shroud is
 * roughly a pixel wide at chase distance, and a one-pixel dark line against a
 * bright sky breaks into dashes under any resampling. 18 mm of bright stainless
 * survives; it is technically oversize and it is the right call.
 */
export const buildStandingRigging = (): Group => {
  const g = new Group()
  const w = rigging()
  const R = 0.013

  g.add(strut(STEMHEAD, HOUNDS, w, R * 1.15, 8)) // forestay
  g.add(strut([0, 0.9, 3.42], [0, MAST_TOP_Y - 0.06, MAST_Z], w, R, 8)) // backstay

  const spreaderY = MAST_BASE_Y + MAST_HEIGHT * 0.56
  const spreaderTip = 0.95
  for (const side of [-1, 1] as const) {
    // Spreaders sweep aft and cock upward, as they must to bisect the shroud
    // angle; a spreader at dead 90 degrees is a modelling shortcut.
    const tip: P3 = [side * spreaderTip, spreaderY + 0.07, MAST_Z + 0.16]
    const rootPt: P3 = [side * 0.07, spreaderY, MAST_Z]
    const sp = strut(rootPt, tip, sparWood(), 0.028, 8)
    g.add(sp)

    const chainplate: P3 = [side * 1.16, 0.74, MAST_Z + 0.05]
    g.add(strut(chainplate, tip, w, R, 8)) // cap shroud, lower panel
    g.add(strut(tip, [0, MAST_TOP_Y - 0.35, MAST_Z], w, R, 8)) // cap shroud, upper panel
    // Lower shroud straight to the hounds, and an aft lower for fore-and-aft
    // support: three wires a side is what a masthead rig actually carries.
    g.add(strut([side * 1.1, 0.74, MAST_Z - 0.42], [side * 0.075, spreaderY - 0.15, MAST_Z], w, R * 0.85, 8))
    g.add(strut([side * 1.08, 0.76, MAST_Z + 0.5], [side * 0.075, spreaderY - 0.15, MAST_Z], w, R * 0.85, 8))

    // Bottlescrew at the chainplate — the one piece of rigging hardware that is
    // always visible from the deck.
    const screw = new Mesh(new CylinderGeometry(0.02, 0.02, 0.2, 8), w)
    screw.position.set(chainplate[0], chainplate[1] + 0.1, chainplate[2])
    g.add(screw)
  }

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
): { readonly boom: Group; readonly main: Sail } => {
  const boom = new Group()
  boom.name = 'boom'
  boom.position.set(GOOSENECK[0], GOOSENECK[1], GOOSENECK[2])

  const boomSpar = new Mesh(new CylinderGeometry(0.045, 0.058, BOOM_LENGTH, 14), sparWood())
  boomSpar.rotation.x = -Math.PI / 2 // thicker end forward, at the gooseneck
  boomSpar.position.set(0, 0, BOOM_LENGTH / 2)
  boomSpar.scale.set(1, 1, 1.25) // a boom section is deeper than it is wide
  boom.add(boomSpar)

  const metal = rigging()
  const line = cordage()

  // Mainsheet: a two-part tackle from the boom end down to the traveller car,
  // with the tail leading forward. Rope, not wire, and it sags.
  const sheetAnchor: P3 = [0, -0.075, BOOM_LENGTH * 0.84]
  const boomBlock = new Mesh(new BoxGeometry(0.05, 0.1, 0.075), metal)
  boomBlock.position.set(sheetAnchor[0], sheetAnchor[1] - 0.05, sheetAnchor[2])
  boom.add(boomBlock)
  // The falls drop toward the traveller (which sits below and forward of the
  // boom end); their length changes with trim, but at any trim they hang.
  boom.add(rope([0.03, -0.11, BOOM_LENGTH * 0.84], [0.05, -1.05, BOOM_LENGTH * 0.44], line, 0.015, 0.011))
  boom.add(rope([-0.03, -0.11, BOOM_LENGTH * 0.84], [-0.05, -1.05, BOOM_LENGTH * 0.44], line, 0.02, 0.011))

  // Kicking strap (vang) from under the boom down to the mast foot. This is
  // what holds the boom DOWN, and it is conspicuous by its absence.
  const vang = new Mesh(new CylinderGeometry(0.028, 0.034, 0.62, 10), metal)
  vang.position.set(0, -0.32, 0.5)
  vang.rotation.x = -0.62
  boom.add(vang)

  // Outhaul car and the clew fitting at the aft end.
  const clewFitting = new Mesh(new BoxGeometry(0.05, 0.07, 0.11), metal)
  clewFitting.position.set(0, 0.06, BOOM_LENGTH - 0.06)
  boom.add(clewFitting)

  // Reefing lines lying along the boom, and the sail's own foot fed into the
  // groove — small, but they stop the spar reading as a broom handle.
  boom.add(rope([0.05, -0.02, 0.35], [0.05, -0.02, BOOM_LENGTH - 0.25], line, 0.025, 0.008))
  boom.add(rope([-0.05, -0.02, 0.4], [-0.05, -0.02, BOOM_LENGTH - 0.3], line, 0.03, 0.008))

  // Lazy jacks: the light lines from the topping-lift area down to the boom
  // that catch the sail when it drops. They frame the mainsail beautifully.
  for (const side of [-1, 1] as const) {
    boom.add(rope([side * 0.02, 0.0, 1.1], [side * 0.55, 3.1, 0.55], line, -0.12, 0.007))
    boom.add(rope([side * 0.02, 0.0, 2.2], [side * 0.55, 3.1, 0.55], line, -0.14, 0.007))
  }

  // Mainsail corners are LOCAL to the boom pivot: tack at the gooseneck, head
  // just under the masthead, clew at the boom end. The head is a real headboard
  // width rather than a mathematical point, so the top of the sail does not
  // pinch into a needle the way a bare triangle does.
  const luff = MAST_TOP_Y - GOOSENECK[1] - 0.35
  const main = createSail('mainsail', {
    tack: new Vector3(0, 0.06, 0.1),
    head: new Vector3(0, luff, 0.13),
    clew: new Vector3(0, 0.12, BOOM_LENGTH - 0.08),
    roach: 0.62,
    footRound: 0.14,
    maxCamber: B.mainCamber,
  })
  boom.add(main.mesh)

  boom.add(
    ...telltalePair(telltaleGeometry, telltaleMaterials, 'main', 2.4, 0.55, 0.3),
    ...telltalePair(telltaleGeometry, telltaleMaterials, 'main', 4.3, 0.55, 1.4),
    ...telltalePair(telltaleGeometry, telltaleMaterials, 'main', 6.1, 0.55, 2.7),
  )
  return { boom, main }
}

/**
 * A large overlapping genoa. The sheeting pivot hangs off a mount raked onto
 * the forestay, so `jib.rotation.y` swings the clew about the luff exactly as a
 * headsail does — the luff itself stays hanked to the wire.
 *
 * Corners are given in HEEL space (where the rig's other dimensions live) and
 * converted into the raked pivot's local frame, because writing them out
 * pre-rotated by 22 degrees would be unreadable and impossible to adjust.
 */
export const buildJibRig = (
  telltaleGeometry: BoxGeometryType,
  telltaleMaterials: TelltaleMaterials,
): { readonly jibMount: Group; readonly jib: Group; readonly headsail: Sail } => {
  // Order matters, and it was wrong. The sheeting node used to sit INSIDE the
  // forestay rake, so easing the sheet swung the sail about the raked stay --
  // which carries the clew outboard AND DOWN. On a reach that put the foot of
  // the headsail under water, where it rendered as a white slab lying on the
  // sea alongside the boat.
  //
  // A real jib sheets about a roughly VERTICAL axis: the sheet leads to a deck
  // track and the clew swings level, not down. So the rotating node now sits
  // OUTSIDE the rake and the rake is applied beneath it. Same sail, same tack
  // on the stemhead, but the swing is horizontal and the foot keeps its
  // clearance at any sheet angle instead of only when hard in.
  const jibMount = new Group()
  jibMount.position.set(STEMHEAD[0], STEMHEAD[1], STEMHEAD[2])

  const jib = new Group()
  jib.name = 'jib'
  jibMount.add(jib)

  const jibRake = new Group()
  jibRake.rotation.x = FORESTAY_RAKE_RAD
  jib.add(jibRake)

  // Heel-space -> pivot-local: undo the mount translation, then the rake.
  const toLocal = (heel: P3): Vector3 => {
    const v = new Vector3(heel[0] - STEMHEAD[0], heel[1] - STEMHEAD[1], heel[2] - STEMHEAD[2])
    return v.applyAxisAngle(new Vector3(1, 0, 0), -FORESTAY_RAKE_RAD)
  }

  const headsail = createSail('jibSail', {
    // Tack just above the stemhead fitting; head a touch below the hounds so
    // the halyard sheave and the swivel have somewhere to live.
    tack: toLocal([0, STEMHEAD[1] + 0.18, STEMHEAD[2] + 0.06]),
    head: toLocal([HOUNDS[0], HOUNDS[1] - 0.25, HOUNDS[2] - 0.1]),
    // Clew brought FORWARD from z = 0.85 (a genoa overlapping the main) to just
    // abaft the mast — a working jib. The overlap looked right at anchor and was
    // the other half of the foot-in-the-water problem: it made the foot 4.3 m
    // long, and foot length IS the lever arm the heel acts on when the sail is
    // eased. Shortening it to ~3.5 m takes roughly a fifth off the clew's fall.
    // Clew raised from 1.55 and the foot flattened from 0.22 round, because the
    // sail rotates RIGIDLY about the forestay: eased for a reach the clew swings
    // some four metres outboard, and at that lever arm even a modest heel drops
    // it hard (11 degrees x 4 m is 0.76 m of fall). With the old geometry the
    // foot went half a metre UNDER the water and the headsail rendered as a
    // white slab lying on the sea alongside the boat. A real sheet holds the
    // clew up; this rig has no sheet doing that, so the clearance has to be
    // built into the sail.
    clew: toLocal([0, 2.20, 0.05]),
    roach: 0.06, // a headsail leech is nearly straight — it has no battens
    footRound: 0.10,
    maxCamber: B.jibCamber,
  })
  jibRake.add(headsail.mesh)

  jibRake.add(
    ...telltalePair(telltaleGeometry, telltaleMaterials, 'jib', 2.2, 0.5, 0.8),
    ...telltalePair(telltaleGeometry, telltaleMaterials, 'jib', 3.9, 0.5, 2.1),
  )
  return { jibMount, jib, headsail }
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
  rudder.position.set(0, -0.15, 3.35)

  const wood = joineryMaterial()
  const metal = stainless()

  // Blade: a foil with real thickness and a swept trailing edge, not a plank.
  // Built as a stack of tapering slabs so the tip narrows in chord as well as
  // thickness — the outline is what shows above the water in a heeled shot.
  for (let i = 0; i < 5; i++) {
    const t = i / 4
    const chord = 0.52 - 0.16 * t
    const thick = 0.062 - 0.028 * t
    const slab = new Mesh(new BoxGeometry(thick, 0.28, chord), metal)
    slab.position.set(0, -0.14 - i * 0.27, 0.04 + t * 0.16)
    rudder.add(slab)
  }
  const stock = new Mesh(new CylinderGeometry(0.032, 0.032, 0.5, 10), metal)
  stock.position.set(0, 0.05, -0.02)
  rudder.add(stock)

  // Tiller: a laminated arm, tapering forward, rising slightly as it reaches
  // into the cockpit so it clears the bridgedeck.
  const tiller = new Mesh(new CylinderGeometry(0.028, 0.042, 1.5, 10), wood)
  tiller.name = 'tiller'
  tiller.rotation.x = Math.PI / 2 - 0.09
  tiller.position.set(0, 0.79, -0.78)
  rudder.add(tiller)
  const head = new Mesh(new BoxGeometry(0.075, 0.09, 0.16), metal)
  head.position.set(0, 0.72, -0.05)
  rudder.add(head)

  // Tiller extension, angled up and inboard toward where a hand would be.
  rudder.add(strut([0, 0.88, -1.48], [0.3, 1.1, -1.18], wood, 0.016, 8))

  return rudder
}
