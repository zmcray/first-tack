import { BufferAttribute, BufferGeometry } from 'three'

/**
 * The hull's lines plan and the lofting machinery that skins it.
 *
 * Stations run bow(-Z) -> stern(+Z). Each carries four half-beams and two
 * heights, which is the minimum needed to describe a hull anyone would call
 * fair rather than boxy:
 *
 *   sheer half-beam     the deck edge
 *   knuckle half-beam   the WIDEST point, a little below the sheer
 *   water half-beam     the beam at the waterline
 *   keel                the centreline depth of the canoe body
 *
 * The knuckle is the whole point. A hull whose widest point is the deck edge
 * has slab topsides and reads as a bathtub; a real yacht carries its maximum
 * beam below the rail and rolls back IN to the deck above it. That reverse is
 * called tumblehome, and it is what makes a topside catch a long soft highlight
 * from the sky instead of a flat wash of one colour.
 *
 * The sheer sweeps: high and proud at the stem, dipping to its lowest point
 * just aft of midships, lifting again to the transom. A sheer that does not
 * sweep is the other half of "boxy".
 */

/** A longitudinal rail: half-beam and height at one station. */
export interface Rail {
  readonly hb: number
  readonly y: number
}

/** [z, sheerHalfBeam, knuckleHalfBeam, waterHalfBeam, sheerY, keelY] */
export type Station = readonly [number, number, number, number, number, number]

/**
 * Control stations for a ~7 m keelboat: 2.6 m beam, fine entry forward, max
 * beam a touch aft of midships, a moderately powerful run aft to a small
 * transom. Resampled below into the faired set everything is built against.
 */
export const CONTROL_STATIONS: ReadonlyArray<Station> = [
  [-3.60, 0.035, 0.045, 0.02, 1.07, 0.03], // stem
  [-3.20, 0.24, 0.27, 0.13, 0.965, -0.22],
  [-2.70, 0.50, 0.55, 0.33, 0.878, -0.47],
  [-2.00, 0.83, 0.90, 0.66, 0.792, -0.685],
  [-1.15, 1.09, 1.17, 0.95, 0.727, -0.815],
  [-0.25, 1.21, 1.30, 1.11, 0.699, -0.868], // max beam, deepest canoe body
  [0.65, 1.22, 1.30, 1.12, 0.705, -0.848],
  [1.55, 1.16, 1.23, 1.04, 0.739, -0.742],
  [2.40, 1.04, 1.09, 0.89, 0.793, -0.545],
  [3.05, 0.91, 0.94, 0.73, 0.845, -0.345],
  [3.35, 0.83, 0.85, 0.63, 0.874, -0.205], // transom bottom edge
]

/** Centripetal-ish Catmull-Rom on one component across the control stations. */
export const catmull = (p0: number, p1: number, p2: number, p3: number, f: number): number => {
  const f2 = f * f
  const f3 = f2 * f
  return 0.5 * (2 * p1 + (-p0 + p2) * f + (2 * p0 - 5 * p1 + 4 * p2 - p3) * f2 + (-p0 + 3 * p1 - 3 * p2 + p3) * f3)
}

/**
 * Resample the control stations to a denser, spline-smooth set so the lofted
 * hull reads as a fair curved surface rather than a faceted shell. Endpoints
 * (stem, transom) are preserved exactly so the closing geometry still lands
 * on them.
 */
export const resampleStations = (control: ReadonlyArray<Station>, subdivisions: number): Station[] => {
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
      const row: number[] = []
      for (let k = 0; k < 6; k++) row.push(catmull(p0[k], p1[k], p2[k], p3[k], f))
      out.push(row as unknown as Station)
    }
  }
  out.push(control[n - 1]) // exact transom
  return out
}

/** The faired station set the whole boat is built against. */
export const STATIONS: ReadonlyArray<Station> = resampleStations(CONTROL_STATIONS, 6)
export const N = STATIONS.length

/**
 * Overhangs. The station table is a table of half-breadths at a fore-and-aft
 * position, which by construction makes both ends vertical slabs — a plumb stem
 * and a plumb transom, the profile of a barge. Real overhangs are a shear: the
 * higher up the hull you are, the further forward the stem reaches and the
 * further aft the transom hangs. Applying that as a post-process keeps the
 * table readable (it stays a lines plan) while the silhouette gets its rake.
 */
export const overhang = (y: number, z: number): number => {
  const aft = Math.max(0, (z - 1.9) / 1.45)
  const fwd = Math.max(0, (-2.35 - z) / 1.25)
  return z + aft * aft * 0.44 * (y + 0.3) - fwd * fwd * 0.62 * (y + 0.25)
}

/** Boot-stripe band: a thin dark ribbon straddling the waterline (y=0). */
export const BOOT_TOP = 0.075
export const BOOT_BOT = -0.055
/** Top of the "wet" band: the height spray and the boat's own wave keep soaked. */
export const WET_TOP = 0.34

/** Height of the knuckle (max beam) as a fraction of the way down from the
 *  sheer to the waterline. Low enough that the tumblehome above it reads. */
const KNUCKLE_T = 0.44

export const knuckleY = (s: Station): number => s[4] - KNUCKLE_T * (s[4] - BOOT_TOP)

export type RailFn = (s: Station) => Rail

export const railSheer: RailFn = (s) => ({ hb: s[1], y: s[4] })
export const railKnuckle: RailFn = (s) => ({ hb: s[2], y: knuckleY(s) })
export const railWet: RailFn = (s) => ({
  // Lerp the half-beam between the knuckle and the waterline so the wet band's
  // top edge follows the real surface rather than floating off it.
  hb: s[2] + (s[3] - s[2]) * ((knuckleY(s) - WET_TOP) / Math.max(knuckleY(s) - BOOT_TOP, 1e-3)),
  y: WET_TOP,
})
export const railBootTop: RailFn = (s) => ({ hb: s[3], y: BOOT_TOP })
export const railBootBot: RailFn = (s) => ({ hb: s[3], y: BOOT_BOT })
export const railKeel: RailFn = (s) => ({ hb: 0, y: s[5] })

/**
 * Deck half-beam and sheer height at an arbitrary fore-aft position, lerped
 * between the faired stations. Used to seat deck furniture (stanchions, pulpit,
 * cleats) on the rail so they ride the real curve of the hull, not a guess.
 * The z given and returned is post-overhang, so callers can place fittings in
 * the coordinates they actually see.
 */
export const railAtZ = (z: number): Rail => {
  for (let i = 0; i < N - 1; i++) {
    const a = STATIONS[i]
    const b = STATIONS[i + 1]
    const az = overhang(a[4], a[0])
    const bz = overhang(b[4], b[0])
    if (z >= az && z <= bz) {
      const t = (z - az) / Math.max(bz - az, 1e-6)
      return { hb: a[1] + (b[1] - a[1]) * t, y: a[4] + (b[4] - a[4]) * t }
    }
  }
  const e = STATIONS[z < overhang(STATIONS[0][4], STATIONS[0][0]) ? 0 : N - 1]
  return { hb: e[1], y: e[4] }
}

/**
 * Skin a hull band between two longitudinal rails as an indexed strip on BOTH
 * sides of the centreline. Vertices are shared station-to-station so
 * computeVertexNormals smooths the surface along its length, and each band is
 * its own mesh so it can carry its own finish — the hard edge where two bands
 * meet is exactly the crisp painted line a real hull shows at the boot top.
 *
 * UVs run u fore-and-aft (metres along the hull, so wood grain and plank lines
 * run the right way and never stretch) and v bottom-to-top across the band,
 * which is what the waterline roughness ramp needs.
 */
export const loftBand = (top: RailFn, bot: RailFn, uScale = 0.55, inflate = 0): BufferGeometry => {
  const pos: number[] = []
  const uv: number[] = []
  const pushRow = (rail: RailFn, side: number, v: number): void => {
    for (let i = 0; i < N; i++) {
      const s = STATIONS[i]
      const r = rail(s)
      pos.push(side * (r.hb + inflate), r.y, overhang(r.y, s[0]))
      uv.push((s[0] - STATIONS[0][0]) * uScale, v)
    }
  }
  // Rows: 0=stbd top, 1=stbd bot, 2=port top, 3=port bot.
  pushRow(top, 1, 1)
  pushRow(bot, 1, 0)
  pushRow(top, -1, 1)
  pushRow(bot, -1, 0)

  const idx: number[] = []
  // Wound so the front face points OUTBOARD on both sides (the port call below
  // passes its corners pre-mirrored). Inward-facing fronts get back-face culled
  // and the hull reads as a hollow shell you can see straight through.
  const quad = (t0: number, t1: number, b0: number, b1: number): void => {
    idx.push(t0, t1, b0, t1, b1, b0)
  }
  for (let i = 0; i < N - 1; i++) {
    quad(i, i + 1, N + i, N + i + 1) // starboard
    quad(2 * N + i + 1, 2 * N + i, 3 * N + i + 1, 3 * N + i) // port (reversed winding)
  }

  const geo = new BufferGeometry()
  geo.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3))
  geo.setAttribute('uv', new BufferAttribute(new Float32Array(uv), 2))
  geo.setIndex(idx)
  geo.computeVertexNormals()
  return geo
}

/**
 * Skin a run of rails as ONE surface, top rail first. Unlike a stack of
 * separate bands this shares vertices across every rail, so
 * computeVertexNormals smooths right through the knuckle — which is the whole
 * point of a round-bilge hull. Lofting the topsides as three separate bands
 * instead leaves a hard crease line running the length of the boat at every
 * join, and the eye reads those creases as chines on a hull that has none.
 *
 * Texture v is derived from each vertex's real HEIGHT between the boot top and
 * the sheer, not from its row index. That matters because the sheer sweeps: a
 * per-row constant v would tilt the wet band with the sheer line instead of
 * keeping it level with the water, which is the one thing it must do.
 */
export const loftSurface = (rails: readonly RailFn[], uScale = 0.55): BufferGeometry => {
  const rows = rails.length
  const pos: number[] = []
  const uv: number[] = []
  for (const side of [1, -1] as const) {
    for (let r = 0; r < rows; r++) {
      for (let i = 0; i < N; i++) {
        const s = STATIONS[i]
        const rail = rails[r](s)
        pos.push(side * rail.hb, rail.y, overhang(rail.y, s[0]))
        uv.push((s[0] - STATIONS[0][0]) * uScale, (rail.y - BOOT_TOP) / Math.max(s[4] - BOOT_TOP, 1e-3))
      }
    }
  }
  const idx: number[] = []
  const half = rows * N
  for (let r = 0; r < rows - 1; r++) {
    for (let i = 0; i < N - 1; i++) {
      const a = r * N + i
      idx.push(a + 1, a + N, a, a + N + 1, a + N, a + 1) // starboard, front faces +X
      const b = half + a
      idx.push(b, b + N, b + 1, b + 1, b + N, b + N + 1) // port, front faces -X
    }
  }
  const geo = new BufferGeometry()
  geo.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3))
  geo.setAttribute('uv', new BufferAttribute(new Float32Array(uv), 2))
  geo.setIndex(idx)
  geo.computeVertexNormals()
  return geo
}

/**
 * The side decks. Not a flat ruled surface rail-to-rail: a real deck is crowned
 * (cambered) so water runs off it, and the crown is what catches the long
 * highlight down the side deck in every photograph of a boat. Built as a fan of
 * spanwise segments so the camber is a curve, not a crease.
 */
export const deckSurface = (
  innerEdge: (z: number) => number = () => 0,
  crown = 0.075,
  spans = 8,
): BufferGeometry => {
  const pos: number[] = []
  const uv: number[] = []
  // Two half-decks, each running from its own rail inboard to `innerEdge`. When
  // the inner edge is zero they meet on the centreline and the deck is solid;
  // where it opens out, the gap between them IS the cockpit. Without this the
  // deck is a lid over the whole boat and every cockpit fitting is buried under
  // it — which is exactly what the first-person camera was looking at.
  const deckY = (s: Station, t: number): number =>
    s[4] + crown * (1 - t * t) * Math.min(1, s[1] / 0.5)

  for (const side of [1, -1] as const) {
    for (let i = 0; i < N; i++) {
      const s = STATIONS[i]
      const z = overhang(s[4], s[0])
      const inner = Math.min(innerEdge(z), s[1])
      for (let j = 0; j <= spans; j++) {
        const f = j / spans
        const hb = inner + (s[1] - inner) * f
        const x = side * hb
        pos.push(x, deckY(s, hb / Math.max(s[1], 1e-3)), z)
        uv.push(x * 0.9, z * 0.9)
      }
    }
  }

  const idx: number[] = []
  const cols = spans + 1
  const half = N * cols
  for (let i = 0; i < N - 1; i++) {
    for (let j = 0; j < spans; j++) {
      const a = i * cols + j
      idx.push(a, a + cols, a + 1, a + 1, a + cols, a + cols + 1)
      const b = half + a
      idx.push(b + 1, b + cols, b, b + cols + 1, b + cols, b + 1)
    }
  }
  const geo = new BufferGeometry()
  geo.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3))
  geo.setAttribute('uv', new BufferAttribute(new Float32Array(uv), 2))
  geo.setIndex(idx)
  geo.computeVertexNormals()
  return geo
}

/**
 * Close the transom. Raked aft by the overhang shear and dished slightly, so it
 * reads as a panel with shape rather than the end of a box. Split at the boot
 * so the counter above and the bottom paint below keep their own finishes.
 */
export const transomPanels = (): { readonly upper: BufferGeometry; readonly bottom: BufferGeometry } => {
  const s = STATIONS[N - 1]
  const rails: RailFn[] = [railSheer, railKnuckle, railWet, railBootTop, railBootBot, railKeel]
  const cols = 9

  const panel = (from: number, to: number): BufferGeometry => {
    const pos: number[] = []
    const uv: number[] = []
    const rows = to - from + 1
    for (let r = from; r <= to; r++) {
      const rail = rails[r](s)
      for (let j = 0; j < cols; j++) {
        const t = (j / (cols - 1)) * 2 - 1
        const x = t * rail.hb
        // A shallow dish: the middle of a transom stands slightly proud of its
        // corners, so it catches light across rather than flat-on.
        const z = overhang(rail.y, s[0]) + 0.055 * (1 - t * t)
        pos.push(x, rail.y, z)
        uv.push(x * 0.6, rail.y * 0.6)
      }
    }
    const idx: number[] = []
    for (let r = 0; r < rows - 1; r++) {
      for (let j = 0; j < cols - 1; j++) {
        const a = r * cols + j
        // Rows run sheer -> keel, so this order faces the panel AFT (+Z), the
        // side a transom is actually seen from.
        idx.push(a, a + cols, a + 1, a + 1, a + cols, a + cols + 1)
      }
    }
    const geo = new BufferGeometry()
    geo.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3))
    geo.setAttribute('uv', new BufferAttribute(new Float32Array(uv), 2))
    geo.setIndex(idx)
    geo.computeVertexNormals()
    return geo
  }

  return { upper: panel(0, 3), bottom: panel(4, 5) }
}
