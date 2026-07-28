import { Color, Group, Mesh } from 'three'
import {
  BRICKELL_X,
  BRICKELL_Z,
  DOWNTOWN_X,
  DOWNTOWN_Z,
  GROVE_Z,
  MAINLAND_SHORE_X,
  MAINLAND_SHORE_Z,
  SKIRT_M,
} from './geography'
import type { BayMaterials } from './materials'
import { createMeshwork, pushBox, pushRibbon, type Meshwork, type RibbonPoint } from './meshwork'
import { BAY_HUES, rangeGraded } from './palette'
import { between, mulberry32, wobble } from './random'

/**
 * The west side of the bay: Miami's skyline, and the shore it stands on.
 *
 * This is the signature of the place. Sailing Biscayne Bay in the late afternoon,
 * the thing that tells you where you are is not any one building — it is the
 * MASSING: a dense picket of towers at Brickell, a second, taller, hazier
 * cluster behind and north of it at downtown, and then the line dropping away
 * south into the low green canopy of Coconut Grove. Get that profile and the
 * order of it right and the city is recognisable at four hundred triangles; get
 * it wrong and no amount of per-building detail rescues it.
 *
 * Everything here is authored as silhouette. With the sun in the west the towers
 * are seen edge-on to the light from a boat in the bay, so their bay-facing
 * walls are lit only by the sky — which is what makes a sunset skyline read as
 * cut paper. The two things that break up that flat shape are the same two that
 * do it in life: glass catching the low sun on whichever faces are turned toward
 * it, and windows starting to come on.
 */

/** Bay-facing tower walls are dark; these are the tiny handful of exceptions. */
const LIGHT_CHANCE = 0.55
const GLASS_CHANCE = 0.62

interface ClusterSpec {
  /** Line the cluster stands on (world X) and how far towers scatter behind it. */
  readonly x: number
  readonly depthSpreadM: number
  readonly z: readonly [number, number]
  readonly count: number
  /** Tower height (m) at the cluster's dense heart, and at its thin ends. */
  readonly peakM: number
  readonly edgeM: number
  /** Where along the run the cluster is densest (0..1). */
  readonly heart: number
  readonly seed: number
  /** Representative range for the distance grade. */
  readonly rangeM: number
  readonly valueScale: number
}

/**
 * One cluster of towers.
 *
 * The height profile is a shaped bump rather than a uniform random draw, because
 * a random draw produces a hedge and a real downtown produces a *hill* — a
 * central knot of tall buildings falling away at both ends. The per-tower
 * randomness rides on top of that bump so the outline is ragged without losing
 * the shape.
 */
const pushCluster = (
  mass: Meshwork,
  glass: Meshwork,
  lights: Meshwork,
  spec: ClusterSpec,
): void => {
  const rand = mulberry32(spec.seed)
  const hues = rangeGraded(BAY_HUES.towerMass, spec.rangeM, spec.valueScale)
  const glassHue = rangeGraded([BAY_HUES.glass], spec.rangeM, spec.valueScale)[0]
  const [z0, z1] = spec.z

  for (let i = 0; i < spec.count; i++) {
    // Jitter the station so the row is not a lattice, but keep it monotonic so
    // the cluster still has a north end and a south end.
    const t = (i + between(rand, 0.15, 0.85)) / spec.count
    const z = z0 + (z1 - z0) * t
    const x = spec.x - rand() * spec.depthSpreadM

    // Distance from the heart, remapped so the falloff is gentle in the middle
    // and steep at the ends — the profile of a downtown, not of a bell curve.
    const fromHeart = Math.min(1, Math.abs(t - spec.heart) / Math.max(spec.heart, 1 - spec.heart))
    const profile = Math.pow(Math.cos((fromHeart * Math.PI) / 2), 0.8)
    const height = (spec.edgeM + (spec.peakM - spec.edgeM) * profile) * between(rand, 0.62, 1.12)

    // Slab proportions: real towers are tall and thin, and the single loudest
    // "these are boxes" tell is a footprint that scales with height.
    const halfWidth = between(rand, 11, 25)
    const halfDepth = between(rand, 9, 20)
    const rotY = between(rand, -0.35, 0.35)
    const side = hues[i % hues.length]

    pushBox(mass, { x, z, halfWidth, halfDepth, base: SKIRT_M, top: height, rotY, side })

    // A setback on the upper third. This is the whole reason a skyline has an
    // interesting silhouette rather than a flat-topped comb.
    if (rand() < 0.42) {
      const setbackTop = height * between(rand, 1.06, 1.24)
      pushBox(mass, {
        x,
        z,
        halfWidth: halfWidth * between(rand, 0.5, 0.76),
        halfDepth: halfDepth * between(rand, 0.5, 0.76),
        base: height - 2,
        top: setbackTop,
        rotY,
        side,
      })
      if (rand() < 0.3) {
        pushBox(mass, {
          x,
          z,
          halfWidth: 1.6,
          halfDepth: 1.6,
          base: setbackTop - 2,
          top: setbackTop + between(rand, 14, 44),
          rotY,
          side,
        })
      }
    }

    // Curtain wall: a slab standing half a metre proud of two opposite faces, so
    // each tower shows a glass ribbon on a different pair of bearings once the
    // yaw jitter is applied. Whichever of those bearings the sun happens to be
    // on is the one that lights up — nothing here knows or assumes where it is.
    if (rand() < GLASS_CHANCE) {
      pushBox(glass, {
        x,
        z,
        halfWidth: halfWidth * between(rand, 0.44, 0.7),
        halfDepth: halfDepth + 0.5,
        base: between(rand, 8, 26),
        top: height - between(rand, 2, 8),
        rotY,
        side: glassHue,
      })
    }

    // Windows coming up. Horizontal bands rather than a grid of squares: at two
    // and a half kilometres a single floor of a tower is a third of a pixel, so
    // the only honest thing to draw is the row.
    if (rand() < LIGHT_CHANCE) {
      const warmth = between(rand, 0.35, 1)
      const glow = new Color().setRGB(
        BAY_HUES.window[0] * warmth,
        BAY_HUES.window[1] * warmth,
        BAY_HUES.window[2] * warmth,
      )
      const bands = 1 + Math.floor(rand() * 3)
      for (let b = 0; b < bands; b++) {
        const at = height * between(rand, 0.3, 0.9)
        pushBox(lights, {
          x,
          z,
          halfWidth: halfWidth * between(rand, 0.5, 0.85),
          halfDepth: halfDepth + 0.65,
          base: at,
          top: at + between(rand, 2.5, 5),
          rotY,
          side: glow,
        })
      }
    }
  }
}

/**
 * The mainland's waterfront: a continuous low edge running the whole north-south
 * length of the west side.
 *
 * Structurally the most important object in the module and the least
 * interesting to look at. Without it the towers stand in open water with a strip
 * of sea visible under them, which no amount of skyline detail survives.
 */
const pushShoreline = (mesh: Meshwork, seed: number): void => {
  const rand = mulberry32(seed)
  const edge = wobble(rand, 4)
  const detail = wobble(rand, 7)
  const hues = rangeGraded(
    [BAY_HUES.podium, BAY_HUES.groveCanopy[0], BAY_HUES.groveCanopy[1]],
    1900,
    0.85,
  )
  const [z0, z1] = MAINLAND_SHORE_Z
  const stations = 90
  const points: RibbonPoint[] = []
  for (let i = 0; i <= stations; i++) {
    const t = i / stations
    const z = z0 + (z1 - z0) * t
    // The waterfront is built up in the north (seawalls, podiums, marinas) and
    // green in the south past the Grove: one ribbon, two characters.
    const urban = 1 - Math.min(1, Math.max(0, (t - 0.52) / 0.22))
    const crest = 7 + 16 * urban + 5.5 * (1 + edge(t)) + 2.2 * detail(t * 2.6)
    points.push({
      x: MAINLAND_SHORE_X + 34 * edge(t * 0.7),
      z,
      crest,
      face: hues[urban > 0.5 ? 0 : 1],
      top: hues[urban > 0.5 ? 0 : 2],
    })
  }
  pushRibbon(mesh, points, { inland: [-1, 0], depth: 260, base: SKIRT_M, backScale: 0.85 })
}

/**
 * Coconut Grove: tree canopy, not buildings.
 *
 * The Grove reads from the water as an unbroken low green mass with a very few
 * pale mid-rises standing out of it, and that contrast — the towers stopping and
 * the green starting — is what fixes Brickell's southern end in place.
 */
const pushGrove = (canopy: Meshwork, mass: Meshwork, seed: number): void => {
  const rand = mulberry32(seed)
  const tops = wobble(rand, 6)
  const hues = rangeGraded(BAY_HUES.groveCanopy, 2150, 0.92)
  const buildingHues = rangeGraded(BAY_HUES.groveBuilding, 2150, 0.92)
  const [z0, z1] = GROVE_Z

  const stations = 48
  const points: RibbonPoint[] = []
  for (let i = 0; i <= stations; i++) {
    const t = i / stations
    points.push({
      x: MAINLAND_SHORE_X - 150 + 60 * tops(t * 0.5),
      z: z0 + (z1 - z0) * t,
      crest: 24 + 9 * tops(t * 3.1),
      face: hues[i % hues.length],
      top: hues[(i + 1) % hues.length],
    })
  }
  pushRibbon(canopy, points, { inland: [-1, 0], depth: 420, base: SKIRT_M, backScale: 0.9 })

  for (let i = 0; i < 6; i++) {
    const t = (i + between(rand, 0.2, 0.8)) / 6
    pushBox(mass, {
      x: MAINLAND_SHORE_X - between(rand, 120, 330),
      z: z0 + (z1 - z0) * t,
      halfWidth: between(rand, 14, 26),
      halfDepth: between(rand, 12, 20),
      base: SKIRT_M,
      top: between(rand, 42, 78),
      rotY: between(rand, -0.4, 0.4),
      side: buildingHues[i % buildingHues.length],
    })
  }
}

export const createMainland = (materials: BayMaterials): Group => {
  const group = new Group()
  group.name = 'bay-mainland'

  const shore = createMeshwork()
  const mass = createMeshwork()
  const glass = createMeshwork()
  const lights = createMeshwork()

  pushShoreline(shore, 0x5eab1)
  pushGrove(shore, mass, 0x9c3d1)

  // Downtown first so the far layer is authored against nothing, then Brickell
  // in front of it. Ranges and value scales are the layering: downtown is
  // further, flatter and lighter; Brickell is nearer, darker and more contrasty.
  pushCluster(mass, glass, lights, {
    x: DOWNTOWN_X,
    depthSpreadM: 220,
    z: DOWNTOWN_Z,
    count: 22,
    peakM: 258,
    edgeM: 74,
    heart: 0.44,
    seed: 0x1f0a3,
    rangeM: 2700,
    // Darkened hard for the sunset staging. At 2-3 km through this haze the
    // buildings sit at ~80% sky colour whatever their albedo, which is what was
    // turning the skyline into a row of flat WHITE BLOCKS on the horizon. The
    // remaining 20% is the only lever left, so it has to carry all the contrast:
    // a city backlit by a low sun is a dark silhouette, not a bright one.
    valueScale: 0.62,
  })
  pushCluster(mass, glass, lights, {
    x: BRICKELL_X,
    depthSpreadM: 300,
    z: BRICKELL_Z,
    count: 34,
    peakM: 302,
    edgeM: 62,
    heart: 0.52,
    seed: 0x2b71c,
    rangeM: 2170,
    valueScale: 0.52,
  })

  const shoreMesh = new Mesh(shore.build(), materials.land)
  shoreMesh.name = 'mainland-shore'
  const massMesh = new Mesh(mass.build(), materials.mass)
  massMesh.name = 'mainland-towers'
  const glassMesh = new Mesh(glass.build(), materials.glass)
  glassMesh.name = 'mainland-glass'
  const lightsMesh = new Mesh(lights.build(), materials.lights)
  lightsMesh.name = 'mainland-lights'

  group.add(shoreMesh, massMesh, glassMesh, lightsMesh)
  return group
}
