import {
  BoxGeometry,
  Color,
  CylinderGeometry,
  Group,
  LatheGeometry,
  Mesh,
  MeshPhysicalMaterial,
  SphereGeometry,
  TorusGeometry,
  Vector2,
} from 'three'
import { RENDER_PARAMS } from '../renderParams'
import { railAtZ } from './hullLines'
import { rope, ropeCoil, strut, type P3 } from './geometry'
import { stainless, COCKPIT_OPENING_HALF_W, COCKPIT_Z, SOLE_Y } from './deck'

const B = RENDER_PARAMS.boat

/**
 * Deck hardware and the running rigging that threads through it.
 *
 * Every fitting here is small, and none of them individually matters. What
 * matters is their absence: a deck with a bare gunwale, no winches, and no rope
 * on it is unmistakably a model of a boat rather than a boat, however good the
 * hull under it is.
 */

/** Braided polyester line: matte, soft, and light so it reads against the deck. */
const cordage = (color = 0xd9d3c4): MeshPhysicalMaterial =>
  new MeshPhysicalMaterial({
    color: new Color(color),
    roughness: 0.88,
    metalness: 0,
    sheen: 0.4,
    sheenRoughness: 0.9,
    envMapIntensity: B.hullEnvIntensity * 0.7,
  })

/**
 * 1x19 stainless standing rigging.
 *
 * Deliberately NOT near-black. Real rigging wire is bright silver and picks up
 * the sky, and at this scale the radius is close to a pixel — a dark wire on a
 * bright sky aliases into a dashed line, which is one of the ugliest and most
 * obvious render tells on a sailing boat. Bright, slightly thick, and metallic
 * survives the resample; thin and dark does not.
 */
export const rigging = (): MeshPhysicalMaterial =>
  new MeshPhysicalMaterial({
    color: new Color(0x8e979e),
    roughness: 0.3,
    metalness: 0.9,
    envMapIntensity: B.sparEnvIntensity * 1.2,
  })

const STANCHION_H = 0.6
const RAIL_ZS = [-3.0, -2.15, -1.3, -0.45, 0.45, 1.35, 2.2]

/**
 * A self-tailing winch: a tapered drum with vertical ribs, a stripper arm and
 * the tailing jaws on top. Three primitives short of a real one, but the
 * silhouette — wide top, waisted drum, dark jaws — is what the eye recognises.
 */
export const buildWinch = (drumRadius = 0.075): Group => {
  const g = new Group()
  const metal = stainless()

  // Lathe the waisted drum profile: a winch is an hourglass, not a cylinder.
  const profile = [
    new Vector2(drumRadius * 0.92, 0),
    new Vector2(drumRadius * 0.98, 0.02),
    new Vector2(drumRadius * 0.86, 0.07),
    new Vector2(drumRadius * 0.84, 0.11),
    new Vector2(drumRadius * 0.95, 0.16),
    new Vector2(drumRadius * 1.12, 0.185),
    new Vector2(drumRadius * 1.1, 0.205),
  ]
  const drum = new Mesh(new LatheGeometry(profile, 22), metal)
  g.add(drum)

  // Vertical gripping ribs.
  for (let i = 0; i < 14; i++) {
    const a = (i / 14) * Math.PI * 2
    const rib = new Mesh(new BoxGeometry(0.006, 0.13, 0.014), metal)
    rib.position.set(Math.cos(a) * drumRadius * 0.9, 0.085, Math.sin(a) * drumRadius * 0.9)
    rib.rotation.y = -a
    g.add(rib)
  }

  // Self-tailing jaws: a dark ring on top, the part that actually reads.
  const jaws = new Mesh(
    new TorusGeometry(drumRadius * 1.02, 0.014, 8, 20),
    new MeshPhysicalMaterial({ color: new Color(0x22282c), roughness: 0.5, metalness: 0.3 }),
  )
  jaws.rotation.x = Math.PI / 2
  jaws.position.y = 0.2
  g.add(jaws)

  return g
}

/** A horn cleat: the classic anvil shape everything gets made off to. */
export const buildCleat = (length = 0.2): Group => {
  const g = new Group()
  const metal = stainless()
  const bar = new Mesh(new CylinderGeometry(0.017, 0.017, length, 10), metal)
  bar.rotation.x = Math.PI / 2
  bar.position.y = 0.055
  g.add(bar)
  for (const end of [-1, 1] as const) {
    const horn = new Mesh(new SphereGeometry(0.022, 10, 8), metal)
    horn.scale.set(1, 0.75, 1.5)
    horn.position.set(0, 0.055, (end * length) / 2)
    g.add(horn)
    const post = new Mesh(new CylinderGeometry(0.019, 0.024, 0.055, 8), metal)
    post.position.set(0, 0.028, end * length * 0.22)
    g.add(post)
  }
  return g
}

/** A block: two cheeks around a sheave, with a becket shackle. */
export const buildBlock = (radius = 0.045): Group => {
  const g = new Group()
  const metal = stainless()
  for (const side of [-1, 1] as const) {
    const cheek = new Mesh(new CylinderGeometry(radius, radius, 0.012, 14), metal)
    cheek.rotation.z = Math.PI / 2
    cheek.position.x = side * 0.019
    g.add(cheek)
  }
  const sheave = new Mesh(
    new CylinderGeometry(radius * 0.82, radius * 0.82, 0.026, 14),
    new MeshPhysicalMaterial({ color: new Color(0x2a3136), roughness: 0.4, metalness: 0.2 }),
  )
  sheave.rotation.z = Math.PI / 2
  g.add(sheave)
  const shackle = new Mesh(new TorusGeometry(0.022, 0.006, 6, 14, Math.PI * 1.4), metal)
  shackle.position.y = radius + 0.018
  g.add(shackle)
  return g
}

/** Lifelines, stanchions and the bow pulpit — the deck's perimeter. */
export const buildGuardrails = (): Group => {
  const g = new Group()
  const metal = stainless()
  const wireM = rigging()

  for (const side of [-1, 1] as const) {
    let prevTop: P3 | null = null
    let prevMid: P3 | null = null
    for (const z of RAIL_ZS) {
      const r = railAtZ(z)
      const x = side * (r.hb - 0.035)
      const base: P3 = [x, r.y, z]
      const top: P3 = [x, r.y + STANCHION_H, z]
      const mid: P3 = [x, r.y + STANCHION_H * 0.52, z]
      // Stanchion in its socket: a tapered tube with a visible base.
      g.add(strut(base, top, metal, 0.011, 8))
      const socket = new Mesh(new CylinderGeometry(0.028, 0.034, 0.06, 10), metal)
      socket.position.set(x, r.y + 0.03, z)
      g.add(socket)
      // Lifelines sag a little between stanchions. Straight ones look welded.
      if (prevTop) g.add(rope(prevTop, top, wireM, 0.012, 0.0055, 6))
      if (prevMid) g.add(rope(prevMid, mid, wireM, 0.016, 0.0055, 6))
      prevTop = top
      prevMid = mid
    }
  }

  // Bow pulpit: a tubular rail wrapping the stem, sweeping up and in to an apex.
  const z0 = RAIL_ZS[0]
  const r0 = railAtZ(z0)
  const apex: P3 = [0, r0.y + STANCHION_H + 0.05, -3.72]
  for (const side of [-1, 1] as const) {
    const footTop: P3 = [side * (r0.hb - 0.035), r0.y + STANCHION_H, z0]
    const knee: P3 = [side * 0.28, r0.y + STANCHION_H + 0.09, -3.5]
    g.add(strut(footTop, knee, metal, 0.014, 8))
    g.add(strut(knee, apex, metal, 0.014, 8))
    const lower: P3 = [side * (r0.hb - 0.035), r0.y + STANCHION_H * 0.52, z0]
    g.add(strut(lower, [side * 0.2, r0.y + 0.42, -3.55], metal, 0.012, 6))
  }

  // Stern pushpit, so the transom end is finished too.
  const zAft = RAIL_ZS[RAIL_ZS.length - 1]
  const rAft = railAtZ(zAft)
  for (const side of [-1, 1] as const) {
    const foot: P3 = [side * (rAft.hb - 0.035), rAft.y + STANCHION_H, zAft]
    const corner: P3 = [side * 0.72, rAft.y + STANCHION_H + 0.02, 3.35]
    g.add(strut(foot, corner, metal, 0.014, 8))
    g.add(strut(corner, [side * 0.72, rAft.y - 0.05, 3.35], metal, 0.014, 8))
  }
  g.add(strut([-0.72, rAft.y + STANCHION_H + 0.02, 3.35], [0.72, rAft.y + STANCHION_H + 0.02, 3.35], metal, 0.014, 8))

  return g
}

/**
 * Winches, cleats, jib tracks and the sheet tails that live around them.
 * Positioned against the faired rail so everything sits ON the deck rather than
 * hovering at a guessed height.
 */
export const buildDeckHardware = (): Group => {
  const g = new Group()
  const metal = stainless()
  const line = cordage()
  const benchY = SOLE_Y + 0.48

  for (const side of [-1, 1] as const) {
    // Primary sheet winch on the coaming, canted outboard as they always are.
    const winch = buildWinch(0.08)
    winch.position.set(side * (COCKPIT_OPENING_HALF_W + 0.12), benchY, COCKPIT_Z - 0.5)
    winch.rotation.z = -side * 0.09
    g.add(winch)

    // The lazy sheet's tail, coiled and dropped on the bench beside it.
    const coil = ropeCoil(line, 0.1, 3)
    coil.position.set(side * (COCKPIT_OPENING_HALF_W - 0.14), benchY + 0.02, COCKPIT_Z + 0.25)
    g.add(coil)

    // Genoa track and car on the side deck.
    const rTrack = railAtZ(-0.2)
    const track = new Mesh(new BoxGeometry(0.05, 0.028, 1.5), metal)
    track.position.set(side * (rTrack.hb - 0.3), rTrack.y + 0.02, -0.35)
    g.add(track)
    const car = buildBlock(0.038)
    car.position.set(side * (rTrack.hb - 0.3), rTrack.y + 0.09, -0.2)
    g.add(car)

    // Mooring cleats forward and aft.
    for (const z of [-2.45, 2.55]) {
      const r = railAtZ(z)
      const cleat = buildCleat(0.2)
      cleat.position.set(side * (r.hb - 0.22), r.y + 0.02, z)
      g.add(cleat)
    }

    // Halyard winch and clutches on the coachroof.
    const cabinWinch = buildWinch(0.055)
    cabinWinch.position.set(side * 0.3, 0.93, 0.22)
    g.add(cabinWinch)
  }

  // Anchor windlass and a bow roller at the stem.
  const rBow = railAtZ(-3.1)
  const roller = new Mesh(new CylinderGeometry(0.045, 0.045, 0.09, 12), metal)
  roller.rotation.z = Math.PI / 2
  roller.position.set(0, rBow.y + 0.04, -3.42)
  g.add(roller)

  return g
}

/**
 * Running rigging that is fixed to the hull: the vang tail, halyard falls
 * coiled at the mast, and the genoa sheets running aft from the tracks. The
 * parts that must swing with a spar live on the spar's own pivot instead.
 */
export const buildRunningRigging = (): Group => {
  const g = new Group()
  const line = cordage()
  const rTrack = railAtZ(-0.2)

  for (const side of [-1, 1] as const) {
    // Genoa sheet: track car aft to the primary winch, with the sag of a lazy
    // sheet on the windward side and a taut one to leeward.
    g.add(
      rope(
        [side * (rTrack.hb - 0.3), rTrack.y + 0.1, -0.2],
        [side * (COCKPIT_OPENING_HALF_W + 0.12), SOLE_Y + 0.56, COCKPIT_Z - 0.5],
        line,
        side > 0 ? 0.035 : 0.11,
        0.012,
      ),
    )
    // Halyard tails hanging down the mast and made off at its foot.
    g.add(rope([side * 0.09, 1.6, -0.42], [side * 0.16, 0.82, -0.34], line, 0.05, 0.01))
  }

  const coil = ropeCoil(line, 0.11, 4)
  coil.position.set(0.24, 0.86, -0.3)
  g.add(coil)

  return g
}

/**
 * Crew. Two figures: one on the windward rail where the weight belongs upwind,
 * one forward trimming. Deliberately NOT at the tiller — the helm camera IS the
 * helmsman, and a body sitting in that seat puts the back of a head in the
 * middle of the product's default view.
 *
 * Kept low-detail on purpose: at any distance where more detail would register,
 * a crude human face reads far worse than a suggestion of one.
 */
export const buildCrew = (): Group => {
  const g = new Group()
  const skin = new MeshPhysicalMaterial({ color: new Color(0x9c7a55), roughness: 0.72, metalness: 0 })
  const oilskin = new MeshPhysicalMaterial({
    color: new Color(0x3f4e57),
    roughness: 0.55,
    metalness: 0,
    sheen: 0.5,
    sheenRoughness: 0.7,
    envMapIntensity: B.hullEnvIntensity,
  })
  const trouser = new MeshPhysicalMaterial({ color: new Color(0x2e3840), roughness: 0.72, metalness: 0 })

  const figure = (): Group => {
    const f = new Group()
    const torso = new Mesh(new CylinderGeometry(0.17, 0.21, 0.48, 12), oilskin)
    torso.position.set(0, 0.3, 0)
    const shoulders = new Mesh(new SphereGeometry(0.21, 12, 10), oilskin)
    shoulders.scale.set(1, 0.6, 0.72)
    shoulders.position.set(0, 0.53, 0)
    const neck = new Mesh(new CylinderGeometry(0.05, 0.06, 0.08, 8), skin)
    neck.position.set(0, 0.62, 0.01)
    const head = new Mesh(new SphereGeometry(0.098, 14, 12), skin)
    head.scale.set(1, 1.12, 1.05)
    head.position.set(0, 0.72, 0.015)
    // Legs, out over the rail. A torso with no legs is a bollard.
    for (const s of [-1, 1] as const) {
      const thigh = new Mesh(new CylinderGeometry(0.075, 0.07, 0.42, 8), trouser)
      thigh.rotation.x = Math.PI / 2
      thigh.position.set(s * 0.09, 0.06, -0.19)
      f.add(thigh)
      const shin = new Mesh(new CylinderGeometry(0.062, 0.055, 0.4, 8), trouser)
      shin.rotation.x = Math.PI / 2.35
      shin.position.set(s * 0.09, -0.12, -0.36)
      f.add(shin)
    }
    f.add(torso, shoulders, neck, head)
    return f
  }

  // ONE figure, sat out on the windward rail forward of the cockpit, facing
  // outboard so we see the back of them. Deliberately forward of the helm
  // camera's eye point and off to one side: a body in the middle of the
  // first-person view is worse than no crew at all, and a crude face at close
  // range reads far more artificial than a silhouette at four metres.
  // Moved forward from z=0.15 once the helm preset was re-aimed at the horizon:
  // the old spot was chosen against a camera that looked DOWN at the sole, and
  // the corrected view put this figure two metres off the eye and dead in the
  // sight line, where a crude body is the weakest thing in the frame. Four-odd
  // metres out is the distance it was designed to read at.
  const railCrew = figure()
  const rRail = railAtZ(-2.6)
  railCrew.position.set(-(rRail.hb - 0.3), rRail.y + 0.16, -2.6)
  railCrew.rotation.y = -Math.PI / 2
  g.add(railCrew)

  return g
}

export { cordage }
