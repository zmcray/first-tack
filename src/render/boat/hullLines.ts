import { BufferAttribute, BufferGeometry } from 'three'
import { facetedGeometry } from './geometry'

/**
 * The hull's lines plan and the lofting machinery that skins it.
 *
 * Cross-section stations run bow(-Z) -> stern(+Z). Each carries the deck
 * half-beam + sheer height (the rail), the half-beam down at the waterline, and
 * the keel (centerline) depth. The deck is wider than the waterline (flare),
 * which gives the topside a subtle outward curve that catches the overhead sky.
 * The sheer sweeps: high at the bow, dipping amidships, lifting again aft.
 */

/** A longitudinal rail: half-beam and height at one station. */
export interface Rail {
  readonly hb: number
  readonly y: number
}

/** [z, deckHalfBeam, waterHalfBeam, sheerY, keelY] */
export type Station = readonly [number, number, number, number, number]

/** The hull's control stations, bow(-Z) -> stern(+Z); resampled below. */
export const CONTROL_STATIONS: ReadonlyArray<Station> = [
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
export const catmull = (p0: number, p1: number, p2: number, p3: number, f: number): number => {
  const f2 = f * f
  const f3 = f2 * f
  return 0.5 * (2 * p1 + (-p0 + p2) * f + (2 * p0 - 5 * p1 + 4 * p2 - p3) * f2 + (-p0 + 3 * p1 - 3 * p2 + p3) * f3)
}

/**
 * Resample the control stations to a denser, spline-smooth set so the lofted
 * hull reads as a fair curved surface rather than a faceted nine-segment shell.
 * The endpoints (raked stem, transom) are preserved exactly so the closing
 * geometry still lands on them.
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

/** The faired station set the whole boat is built against. */
export const STATIONS: ReadonlyArray<Station> = resampleStations(CONTROL_STATIONS, 5)
export const N = STATIONS.length

/**
 * Deck half-beam and sheer height at an arbitrary fore-aft position, lerped
 * between the faired stations. Used to seat deck furniture (stanchions, pulpit,
 * cleats) on the rail so they ride the real curve of the hull, not a guess.
 */
export const railAtZ = (z: number): Rail => {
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
export const BOOT_TOP = 0.1
export const BOOT_BOT = -0.05

export type RailFn = (s: Station) => Rail

export const railSheer: RailFn = (s) => ({ hb: s[1], y: s[3] })
export const railBootTop: RailFn = (s) => ({ hb: s[2], y: BOOT_TOP })
export const railBootBot: RailFn = (s) => ({ hb: s[2], y: BOOT_BOT })
export const railKeel: RailFn = (s) => ({ hb: 0, y: s[4] })

/**
 * Skin a hull band between two longitudinal rails as an indexed strip on BOTH
 * sides of the centerline. Vertices are shared station-to-station so
 * computeVertexNormals smooths the surface along its length (no facets running
 * fore-and-aft). One mesh per band lets each carry its own paint, and the hard
 * edge between bands is exactly the crisp boot-stripe line we want.
 */
export const loftBand = (top: RailFn, bot: RailFn): BufferGeometry => {
  const pos: number[] = []
  const pushRow = (rail: RailFn, side: number): void => {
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

/** The side decks: a ruled surface across the beam from rail to rail. */
export const deckSurface = (): BufferGeometry => {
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

/** Close the transom: bright-finished above the boot, a dark wedge below. */
export const transom = (): { readonly upper: BufferGeometry; readonly bottom: BufferGeometry } => {
  const s = STATIONS[N - 1]
  const sheer = railSheer(s)
  const bb = railBootBot(s)
  const keel = railKeel(s)
  const upper = facetedGeometry([
    -sheer.hb, sheer.y, s[0], sheer.hb, sheer.y, s[0], sheer.hb, bb.y, s[0],
    -sheer.hb, sheer.y, s[0], sheer.hb, bb.y, s[0], -sheer.hb, bb.y, s[0],
  ])
  const bottom = facetedGeometry([-bb.hb, bb.y, s[0], bb.hb, bb.y, s[0], keel.hb, keel.y, s[0]])
  return { upper, bottom }
}
