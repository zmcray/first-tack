import { BoxGeometry, CylinderGeometry, Group, Mesh, SphereGeometry } from 'three'
import { railAtZ } from './hullLines'
import { paint, painted, sparGrey, wire } from './materials'
import { strut, type P3 } from './geometry'

/**
 * Deck furniture: lifelines and pulpit, mooring cleats, primary winches, and a
 * crew figure for life and scale. All of it parents into the hull group so it
 * heels with everything else.
 */

const STANCHION_H = 0.46
const RAIL_ZS = [-2.7, -1.85, -1.0, -0.15, 0.7, 1.55]

/** Lifelines + bow pulpit, so the deck edge reads as a real boat's perimeter
 *  rather than a bare gunwale. */
export const buildGuardrails = (): Group => {
  const g = new Group()
  for (const side of [-1, 1] as const) {
    let prevTop: P3 | null = null
    for (const z of RAIL_ZS) {
      const r = railAtZ(z)
      const x = side * (r.hb - 0.03)
      const base: P3 = [x, r.y, z]
      const top: P3 = [x, r.y + STANCHION_H, z]
      g.add(strut(base, top, sparGrey())) // stanchion post
      if (prevTop) g.add(strut(prevTop, top, wire())) // upper lifeline
      prevTop = top
    }
    // Lower lifeline run, half height, for a second wire like the real thing.
    let prevMid: P3 | null = null
    for (const z of RAIL_ZS) {
      const r = railAtZ(z)
      const mid: P3 = [side * (r.hb - 0.03), r.y + STANCHION_H * 0.5, z]
      if (prevMid) g.add(strut(prevMid, mid, wire()))
      prevMid = mid
    }
  }

  // Bow pulpit: a tubular rail wrapping the stem, the forward stanchions
  // sweeping up and in to an apex over the bow.
  const z0 = -2.7
  const r0 = railAtZ(z0)
  const apex: P3 = [0, r0.y + STANCHION_H + 0.04, -3.5]
  for (const side of [-1, 1] as const) {
    const footTop: P3 = [side * (r0.hb - 0.03), r0.y + STANCHION_H, z0]
    g.add(strut(footTop, apex, sparGrey()))
  }

  return g
}

/** A pair of mooring cleats on the foredeck and the primary sheet winches. */
export const buildDeckHardware = (): Group => {
  const g = new Group()
  for (const side of [-1, 1] as const) {
    const cleat = new Mesh(new BoxGeometry(0.07, 0.05, 0.22), sparGrey())
    const r = railAtZ(-2.2)
    cleat.position.set(side * (r.hb - 0.18), r.y + 0.03, -2.2)
    g.add(cleat)

    const winch = new Mesh(new CylinderGeometry(0.075, 0.09, 0.12, 12), sparGrey())
    winch.position.set(side * 0.62, 0.84, 0.95)
    g.add(winch)
  }
  return g
}

/**
 * A helmsman at the tiller: a simple seated figure for life and scale, in a
 * muted oilskin so it reads as a person without competing with the boat. Kept
 * low-detail (torso + shoulders + head) — at the chase distance that is all
 * that registers, and anything finer would read as clutter.
 */
export const buildCrew = (): Group => {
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
  return helm
}
