import {
  BoxGeometry,
  Color,
  CylinderGeometry,
  Group,
  Mesh,
  MeshPhysicalMaterial,
  Shape,
  ExtrudeGeometry,
} from 'three'
import { RENDER_PARAMS } from '../renderParams'
import { deckSurface } from './hullLines'
import { sharedBoatTextures } from './textures/shared'

const P = RENDER_PARAMS.palette
const B = RENDER_PARAMS.boat

/**
 * The deck, the coachroof and the cockpit.
 *
 * This is the part of the boat the product's default camera lives inside, so
 * detail here is not decoration — it is the whole first-person view. A cockpit
 * that is a dark rectangle reads as a placeholder no matter how good the sails
 * above it are.
 */

/** Laid teak: pale planks separated by black caulking. The caulk lines are what
 *  give the deck its scale — without them it is a beige plane of unknown size. */
const teakMaterial = (): MeshPhysicalMaterial => {
  const teak = sharedBoatTextures().teak
  const m = new MeshPhysicalMaterial({
    map: teak.albedo,
    normalMap: teak.normal,
    roughness: 0.62,
    metalness: 0,
    clearcoat: 0.15,
    clearcoatRoughness: 0.5,
    envMapIntensity: B.hullEnvIntensity * 0.8,
  })
  m.normalScale.set(0.65, 0.65)
  return m
}

/** Painted gelcoat for the coachroof and cockpit mouldings: glossy, but with
 *  just enough hand-laid unfairness in the normal to avoid a perfect surface. */
const gelcoatMaterial = (color: number, roughness = 0.24): MeshPhysicalMaterial => {
  const normal = sharedBoatTextures().gelcoatNormal.clone()
  normal.repeat.set(2, 2)
  normal.needsUpdate = true
  const m = new MeshPhysicalMaterial({
    color: new Color(color),
    normalMap: normal,
    roughness,
    metalness: 0,
    clearcoat: 0.6,
    clearcoatRoughness: 0.1,
    envMapIntensity: B.hullEnvIntensity,
  })
  m.normalScale.set(0.25, 0.25)
  return m
}

/** Varnished mahogany joinery: coamings, hatch trim, grabrails. */
const joineryMaterial = (): MeshPhysicalMaterial => {
  const shared = sharedBoatTextures()
  const albedo = shared.mahogany.albedo.clone()
  const normal = shared.mahogany.normal.clone()
  for (const t of [albedo, normal]) {
    t.repeat.set(0.5, 1)
    t.needsUpdate = true
  }
  const m = new MeshPhysicalMaterial({
    color: new Color(0xffffff),
    map: albedo,
    normalMap: normal,
    roughness: 0.22,
    metalness: 0,
    clearcoat: 0.55,
    clearcoatRoughness: 0.12,
    envMapIntensity: B.hullEnvIntensity,
  })
  m.normalScale.set(0.3, 0.3)
  return m
}

/** Smoked cabin glazing — low roughness so it catches a hard sky glint. */
const glazing = (): MeshPhysicalMaterial =>
  new MeshPhysicalMaterial({
    color: new Color(P.window),
    roughness: 0.05,
    metalness: 0.1,
    clearcoat: 1,
    clearcoatRoughness: 0.02,
    envMapIntensity: 1.6,
  })

/**
 * A rounded-rectangle solid. Every real moulding on a boat has a radius on it —
 * hatches, coachroofs, cockpit wells — and a hard 90-degree box corner is one
 * of the most reliable "this is programmer geometry" tells there is.
 */
const roundedBox = (
  width: number,
  height: number,
  depth: number,
  radius: number,
  material: MeshPhysicalMaterial,
  bevel = 0.02,
): Mesh => {
  const r = Math.min(radius, width / 2 - 1e-3, depth / 2 - 1e-3)
  const shape = new Shape()
  const hw = width / 2 - r
  const hd = depth / 2 - r
  shape.absarc(hw, hd, r, 0, Math.PI / 2, false)
  shape.absarc(-hw, hd, r, Math.PI / 2, Math.PI, false)
  shape.absarc(-hw, -hd, r, Math.PI, Math.PI * 1.5, false)
  shape.absarc(hw, -hd, r, Math.PI * 1.5, Math.PI * 2, false)
  const geo = new ExtrudeGeometry(shape, {
    depth: Math.max(height - bevel * 2, 1e-3),
    bevelEnabled: bevel > 0,
    bevelSize: bevel,
    bevelThickness: bevel,
    bevelSegments: 2,
    curveSegments: 8,
  })
  // ExtrudeGeometry builds in XY and extrudes along +Z; stand it up so the
  // extrusion runs vertically and x/z are the plan dimensions.
  geo.rotateX(-Math.PI / 2)
  geo.translate(0, bevel, 0)
  return new Mesh(geo, material)
}

const COCKPIT_Z = 1.5
const COCKPIT_LEN = 2.1
/** Half-width of the footwell itself, between the two bench fronts. */
const COCKPIT_HALF_W = 0.48
/** Bench depth: how far the seat reaches outboard from the well side. */
const BENCH_DEPTH = 0.38
/** Half-width of the hole cut in the deck — the coaming line. */
const COCKPIT_OPENING_HALF_W = COCKPIT_HALF_W + BENCH_DEPTH
const SOLE_Y = 0.28

/**
 * The half-width of the deck opening at a given fore-and-aft position. Zero
 * everywhere except over the cockpit, where the deck must actually be absent —
 * a boat whose deck runs unbroken over its own cockpit is a raft.
 */
export const deckOpeningHalfWidth = (z: number): number => {
  const fwd = COCKPIT_Z - COCKPIT_LEN / 2
  const aft = COCKPIT_Z + COCKPIT_LEN / 2
  if (z <= fwd - 0.25 || z >= aft + 0.25) return 0
  // Ease the ends so the side decks sweep in and out of the opening rather than
  // stopping dead at a square corner.
  const ease = Math.min(
    1,
    Math.min((z - (fwd - 0.25)) / 0.25, ((aft + 0.25) - z) / 0.25),
  )
  return COCKPIT_OPENING_HALF_W * Math.max(0, ease)
}

/**
 * The cockpit: a well sunk into the deck, teak-soled, with side benches, a
 * mahogany coaming to lean against, a bridgedeck forward and the traveller
 * track across it. Built from the sole upward so the helm camera has real
 * surfaces at real heights to look at.
 */
const buildCockpit = (): Group => {
  const g = new Group()
  const teak = teakMaterial()
  const gel = gelcoatMaterial(P.cabinCream, 0.3)
  const joinery = joineryMaterial()

  // Sole: laid teak, down in the well.
  const sole = new Mesh(new BoxGeometry(COCKPIT_HALF_W * 2 - 0.02, 0.04, COCKPIT_LEN - 0.06), teak)
  sole.position.set(0, SOLE_Y, COCKPIT_Z)
  g.add(sole)

  // The well has to be a CLOSED box, and this is where it previously was not.
  //
  // The deck opening runs out to COCKPIT_OPENING_HALF_W (the coaming line), but
  // the only vertical surfaces were the seat risers at COCKPIT_HALF_W and a
  // single forward bulkhead. Everything outboard of the risers, and the whole
  // after end, opened straight into an unmodelled hull interior — so from any
  // angle across the deck you looked through the boat, and what you saw through
  // it was the ocean being drawn on the far side. A hole you can see the sea
  // through does not read as a cockpit; it reads as a swamped boat, and that is
  // exactly how it was being read.
  //
  // Outboard walls sit at the opening half-width and the risers at the well
  // half-width, so they are 0.38 m apart — nowhere near coplanar, and none of
  // the z-fighting the original note was avoiding.
  // The well is closed as a DARK interior liner, not as cream mouldings.
  //
  // Two goes at this. The first left the well open outboard of the seat risers
  // and the eye went straight through the deck to the sea beyond — a boat you
  // can see the water through reads as swamped. The second closed it with
  // cream gelcoat panels standing exactly on the deck-opening line, and those
  // caught the light at grazing angles and read as a white slab hanging off the
  // boat's side, which was worse: a hole is ambiguous, a bright panel where no
  // panel belongs is not.
  //
  // So: pulled INBOARD of the opening rather than flush with it, run UP past
  // the deck underside so there is no sliver to see between liner and deck, and
  // finished in the same near-black the companionway uses. Interiors are dark.
  // If a few centimetres of this is ever visible from outside it reads as
  // shadow inside the boat, which is exactly what it is.
  const liner = new MeshPhysicalMaterial({
    color: new Color(0x14181b),
    roughness: 0.9,
    metalness: 0,
    envMapIntensity: B.hullEnvIntensity * 0.25,
  })
  const LINER_HALF_W = COCKPIT_OPENING_HALF_W - 0.09
  const LINER_TOP = 0.86
  const linerMidY = (SOLE_Y + LINER_TOP) / 2
  const linerHeight = LINER_TOP - SOLE_Y

  for (const side of [-1, 1] as const) {
    const outboard = new Mesh(new BoxGeometry(0.03, linerHeight, COCKPIT_LEN), liner)
    outboard.position.set(side * LINER_HALF_W, linerMidY, COCKPIT_Z)
    g.add(outboard)
  }
  for (const end of [-1, 1] as const) {
    const bulkhead = new Mesh(new BoxGeometry(LINER_HALF_W * 2, linerHeight, 0.04), liner)
    bulkhead.position.set(0, linerMidY, COCKPIT_Z + (end * COCKPIT_LEN) / 2)
    g.add(bulkhead)
  }
  // Bench undersides, so the eye cannot go under the seat into the same void.
  for (const side of [-1, 1] as const) {
    const underside = new Mesh(new BoxGeometry(BENCH_DEPTH, 0.02, COCKPIT_LEN - 0.08), liner)
    underside.position.set(side * (COCKPIT_HALF_W + BENCH_DEPTH / 2), SOLE_Y + 0.4, COCKPIT_Z + 0.02)
    g.add(underside)
  }

  // Side benches: teak-topped seats either side, at real sitting height (about
  // 0.42 m above the sole), with a gelcoat riser closing them down to the well.
  const BENCH_Y = SOLE_Y + 0.42
  for (const side of [-1, 1] as const) {
    const bench = roundedBox(BENCH_DEPTH, 0.055, COCKPIT_LEN - 0.1, 0.03, teak, 0.012)
    bench.position.set(side * (COCKPIT_HALF_W + BENCH_DEPTH / 2), BENCH_Y, COCKPIT_Z + 0.02)
    g.add(bench)
    const face = new Mesh(new BoxGeometry(0.03, 0.42, COCKPIT_LEN - 0.1), gel)
    face.position.set(side * COCKPIT_HALF_W, SOLE_Y + 0.21, COCKPIT_Z + 0.02)
    g.add(face)
  }

  // Coamings: the varnished lip you brace against, sweeping up toward the
  // forward end. Built in short sections so the top edge follows a curve — a
  // dead-straight coaming is what makes a cockpit look extruded.
  for (const side of [-1, 1] as const) {
    const SEGS = 6
    for (let seg = 0; seg < SEGS; seg++) {
      const t = seg / (SEGS - 1)
      const len = (COCKPIT_LEN + 0.3) / SEGS
      const z = COCKPIT_Z - COCKPIT_LEN / 2 - 0.15 + len * (seg + 0.5)
      const rise = 0.14 + 0.09 * (1 - t) * (1 - t)
      const piece = roundedBox(0.04, rise, len + 0.012, 0.016, joinery, 0.007)
      piece.position.set(side * COCKPIT_OPENING_HALF_W, BENCH_Y + 0.03, z)
      g.add(piece)
    }
  }

  // Bridgedeck forward of the well, with the mainsheet traveller across it.
  const bridge = roundedBox(COCKPIT_HALF_W * 2 + 0.5, 0.07, 0.36, 0.05, teak, 0.014)
  bridge.position.set(0, SOLE_Y + 0.44, COCKPIT_Z - COCKPIT_LEN / 2 - 0.14)
  g.add(bridge)

  const track = new Mesh(new BoxGeometry(1.24, 0.035, 0.06), stainless())
  track.position.set(0, SOLE_Y + 0.5, COCKPIT_Z - COCKPIT_LEN / 2 - 0.14)
  g.add(track)
  const car = new Mesh(new BoxGeometry(0.11, 0.05, 0.09), stainless())
  car.position.set(0.16, SOLE_Y + 0.53, COCKPIT_Z - COCKPIT_LEN / 2 - 0.14)
  g.add(car)

  // Companionway: a real recess into the coachroof's after face, with a dropped
  // washboard across the bottom of it. The DARK HOLE is the point — it is the
  // single cue that tells the eye the boat is hollow and has an inside, and
  // without it the coachroof is a solid block sitting on a deck.
  const cave = new MeshPhysicalMaterial({ color: new Color(0x090d10), roughness: 0.95, metalness: 0 })
  const CW_Z = 0.44
  const opening = new Mesh(new BoxGeometry(0.52, 0.46, 0.44), cave)
  opening.position.set(0, 0.9, CW_Z - 0.2)
  g.add(opening)
  // Varnished surround, so the opening reads as a fitted companionway.
  for (const side of [-1, 1] as const) {
    const jamb = new Mesh(new BoxGeometry(0.05, 0.48, 0.06), joinery)
    jamb.position.set(side * 0.29, 0.9, CW_Z)
    g.add(jamb)
  }
  const lintel = new Mesh(new BoxGeometry(0.63, 0.05, 0.06), joinery)
  lintel.position.set(0, 1.12, CW_Z)
  g.add(lintel)
  // The bottom washboard left in, as it always is when the crew are on deck.
  const washboard = new Mesh(new BoxGeometry(0.5, 0.2, 0.035), joinery)
  washboard.position.set(0, 0.76, CW_Z)
  g.add(washboard)
  // Sliding hatch, pushed forward over the coachroof.
  const hatch = roundedBox(0.56, 0.05, 0.5, 0.05, joinery, 0.012)
  hatch.position.set(0, 1.11, CW_Z - 0.42)
  g.add(hatch)

  // A bulkhead-mounted compass on the after face, beside the companionway: the
  // one instrument a helmsman actually looks at.
  const compass = new Mesh(new CylinderGeometry(0.062, 0.062, 0.05, 16), stainless())
  compass.rotation.x = Math.PI / 2
  compass.position.set(-0.42, 0.95, CW_Z + 0.01)
  g.add(compass)

  // Cockpit drains and a footbrace, small things that cost nothing and read as
  // a boat that has been used.
  for (const side of [-1, 1] as const) {
    const drain = new Mesh(new CylinderGeometry(0.022, 0.022, 0.012, 10), stainless())
    drain.position.set(side * 0.3, SOLE_Y + 0.026, COCKPIT_Z + 0.6)
    g.add(drain)
  }

  return g
}

/** Brushed stainless: tracks, cars, drains, handrails. */
const stainless = (): MeshPhysicalMaterial =>
  new MeshPhysicalMaterial({
    color: new Color(P.spar),
    roughness: 0.28,
    metalness: 0.85,
    envMapIntensity: B.sparEnvIntensity,
  })

/**
 * The coachroof: a low trunk forward of the cockpit with a wraparound window
 * band, a forehatch and grabrails along the top.
 */
const buildCoachroof = (): Group => {
  const g = new Group()
  const gel = gelcoatMaterial(P.cabinCream, 0.22)
  const joinery = joineryMaterial()

  const trunk = roundedBox(1.32, 0.36, 2.5, 0.16, gel, 0.03)
  trunk.position.set(0, 0.74, -0.75)
  g.add(trunk)

  // Window band: a dark ribbon set slightly proud of the trunk sides, plus a
  // varnished surround so it reads as a fitted window and not a painted stripe.
  for (const side of [-1, 1] as const) {
    const surround = new Mesh(new BoxGeometry(0.02, 0.18, 1.62), joinery)
    surround.position.set(side * 0.665, 0.9, -0.78)
    g.add(surround)
    const glassPane = new Mesh(new BoxGeometry(0.02, 0.13, 1.5), glazing())
    glassPane.position.set(side * 0.678, 0.9, -0.78)
    g.add(glassPane)
  }

  // Forehatch: a raised acrylic hatch on an aluminium frame.
  const frame = roundedBox(0.46, 0.055, 0.46, 0.04, stainless(), 0.01)
  frame.position.set(0, 0.94, -1.5)
  g.add(frame)
  const lid = roundedBox(0.38, 0.03, 0.38, 0.03, glazing(), 0.008)
  lid.position.set(0, 0.985, -1.5)
  g.add(lid)

  // Grabrails: the handhold you actually use going forward.
  for (const side of [-1, 1] as const) {
    for (let i = 0; i < 4; i++) {
      const z = -1.75 + i * 0.55
      const foot = new Mesh(new BoxGeometry(0.05, 0.07, 0.07), joinery)
      foot.position.set(side * 0.42, 0.985, z)
      g.add(foot)
    }
    const bar = new Mesh(new CylinderGeometry(0.022, 0.022, 1.75, 8), joinery)
    bar.rotation.x = Math.PI / 2
    bar.position.set(side * 0.42, 1.03, -0.925)
    g.add(bar)
  }

  return g
}

export const buildDeck = (): Group => {
  const deck = new Group()
  const teak = teakMaterial()

  // Laid side decks, crowned so water runs off them, with the cockpit cut out.
  deck.add(new Mesh(deckSurface(deckOpeningHalfWidth), teak))
  deck.add(buildCoachroof())
  deck.add(buildCockpit())

  return deck
}

export {
  stainless,
  joineryMaterial,
  teakMaterial,
  gelcoatMaterial,
  roundedBox,
  SOLE_Y,
  COCKPIT_Z,
  COCKPIT_HALF_W,
  COCKPIT_OPENING_HALF_W,
  COCKPIT_LEN,
}
