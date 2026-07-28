import { BoxGeometry, Group, Mesh } from 'three'
import { RENDER_PARAMS } from '../renderParams'
import { brightwork, paint, painted } from './materials'
import { loftBand, railBootBot, railBootTop, railKeel, railSheer, transom } from './hullLines'

const P = RENDER_PARAMS.palette

/**
 * The hull shell: bright-finished topsides over a boot stripe over antifoul,
 * closed at the transom, with the toe rail, cove stripe and the ballast keel
 * that carries the silhouette the moment the camera dips toward the water.
 *
 * Each band is its own mesh so it can carry its own finish, and the hard edge
 * between two bands is exactly the crisp painted line a real hull shows.
 */
export const buildHullShell = (): Group => {
  const shell = new Group()

  shell.add(new Mesh(loftBand(railSheer, railBootTop), brightwork())) // mahogany topsides
  shell.add(new Mesh(loftBand(railBootTop, railBootBot), painted(P.bootCream, 0.5))) // boot stripe
  shell.add(new Mesh(loftBand(railBootBot, railKeel), paint(P.bottomPaint))) // antifoul
  const t = transom()
  shell.add(new Mesh(t.upper, brightwork()))
  shell.add(new Mesh(t.bottom, paint(P.bottomPaint)))

  // Toe rail: a low varnished mahogany lip standing just inboard of the sheer.
  shell.add(
    new Mesh(
      loftBand(
        (s) => ({ hb: s[1] - 0.015, y: s[3] + 0.08 }),
        (s) => ({ hb: s[1], y: s[3] }),
      ),
      brightwork(),
    ),
  )

  // Cove stripe: a thin cream accent line scribed along the upper topsides, just
  // below the sheer — the classic detail that gives a varnished hull its
  // sheer-line "lift".
  shell.add(
    new Mesh(
      loftBand(
        (s) => ({ hb: s[1] * 0.985, y: s[3] - 0.13 }),
        (s) => ({ hb: s[1] * 0.985, y: s[3] - 0.17 }),
      ),
      painted(P.bootCream, 0.45),
    ),
  )

  return shell
}

/** Keel fin + ballast bulb under the canoe body. */
export const buildKeel = (): Group => {
  const g = new Group()
  const keel = new Mesh(new BoxGeometry(0.16, 1.5, 1.5), paint(P.tar))
  keel.position.set(0, -1.05, 0.2)
  const bulb = new Mesh(new BoxGeometry(0.3, 0.26, 1.4), paint(P.tar))
  bulb.position.set(0, -1.8, 0.2)
  g.add(keel, bulb)
  return g
}
