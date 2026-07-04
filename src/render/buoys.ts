import {
  ConeGeometry,
  CylinderGeometry,
  Group,
  Mesh,
  MeshStandardMaterial,
} from 'three'
import { RENDER_PARAMS } from './renderParams'

/**
 * Three fixed nav buoys spread along the demo course. They are WORLD-anchored
 * landmarks ... never parented to the boat ... so they slide past as the boat
 * sails a beam reach toward the northerly wind, giving the eye real motion
 * parallax (the project needs perceptible movement against the recentered,
 * "infinite" water plane). Each buoy is a simple float cylinder at the
 * waterline plus a cone topmark above it, in DESIGN.md palette colors.
 *
 * World frame: y=0 is the waterline; +Y is up; the boat starts near the origin
 * and works toward -Z / -X, so the buoys are placed ahead of and around that
 * path.
 */

/** Radius of each buoy float (m). */
const FLOAT_RADIUS = 0.55
/** Height of the float cylinder (m); sits centered on the waterline. */
const FLOAT_HEIGHT = 1.4
/** Topmark cone height (m), perched above the float. */
const TOPMARK_HEIGHT = 1.1
/** Topmark base radius (m). */
const TOPMARK_RADIUS = 0.5

interface BuoySpec {
  readonly position: readonly [number, number, number]
  readonly color: number
  readonly name: string
}

/** Fixed world positions along the demo path; spread so the boat passes them. */
const BUOY_SPECS: readonly BuoySpec[] = [
  { position: [40, 0, -30], color: RENDER_PARAMS.palette.portRed, name: 'buoy-port' },
  { position: [-25, 0, -80], color: RENDER_PARAMS.palette.starboardGreen, name: 'buoy-starboard' },
  { position: [60, 0, -120], color: RENDER_PARAMS.palette.buoyOrange, name: 'buoy-mark' },
]

/**
 * One navigation mark: a float cylinder straddling the waterline plus a cone
 * topmark above it. The single source of mark geometry — used by the fixed
 * demo-course buoys here AND the drill gate marks (`render/gateMarkers.ts`),
 * so a visual retune of buoys can never silently miss the gates.
 */
export const makeMark = (color: number): Group => {
  const mark = new Group()

  const material = new MeshStandardMaterial({
    color,
    roughness: 0.55,
    metalness: 0.1,
  })

  // Float: cylinder straddling the waterline so half sits in the water.
  const float = new Mesh(
    new CylinderGeometry(FLOAT_RADIUS, FLOAT_RADIUS, FLOAT_HEIGHT, 16),
    material,
  )
  float.position.y = FLOAT_HEIGHT / 2 - FLOAT_HEIGHT * 0.35

  // Topmark: cone above the float.
  const topmark = new Mesh(
    new ConeGeometry(TOPMARK_RADIUS, TOPMARK_HEIGHT, 16),
    material,
  )
  topmark.position.y = float.position.y + FLOAT_HEIGHT / 2 + TOPMARK_HEIGHT / 2

  mark.add(float)
  mark.add(topmark)

  return mark
}

const makeBuoy = (spec: BuoySpec): Group => {
  const buoy = makeMark(spec.color)
  buoy.name = spec.name

  const [x, y, z] = spec.position
  buoy.position.set(x, y, z)

  return buoy
}

export const createBuoys = (): Group => {
  const group = new Group()
  group.name = 'buoys'
  for (const spec of BUOY_SPECS) {
    group.add(makeBuoy(spec))
  }
  return group
}
