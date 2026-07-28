import { Color, CylinderGeometry, Group, Mesh, MeshPhysicalMaterial } from 'three'
import { RENDER_PARAMS } from '../renderParams'
import {
  loftBand,
  loftSurface,
  railBootBot,
  railBootTop,
  railKeel,
  railKnuckle,
  railSheer,
  railWet,
  transomPanels,
} from './hullLines'
import { sharedBoatTextures } from './textures/shared'

const B = RENDER_PARAMS.boat

/**
 * The hull shell.
 *
 * Two things separate a believable topside from a coloured slab, and neither is
 * geometry. The first is that varnished wood has GRAIN — long fore-and-aft
 * figure that breaks up the reflection and gives the eye something to measure
 * the curvature against. The second is the wet band: a real hull is soaked for
 * a foot or so above the waterline, and wet gelcoat is dramatically glossier and
 * darker than dry. That contrast, right at the boot stripe, is what makes the
 * boat look like it is IN the water rather than sitting on a picture of it.
 */

/**
 * Varnished mahogany topsides. `clearcoat` is doing the real work: varnish is
 * literally a clear film over a coloured substrate, and a single-lobe standard
 * material cannot produce the deep, sharp sky reflection sitting on top of a
 * soft diffuse grain that brightwork shows.
 */
const topsideMaterial = (): MeshPhysicalMaterial => {
  const shared = sharedBoatTextures()
  // Cloned, not shared outright: a clone keeps the same GPU source but carries
  // its own repeat, and the hull wants a far longer grain tile than the joinery
  // cut from the same wood.
  const albedo = shared.mahogany.albedo.clone()
  const normal = shared.mahogany.normal.clone()
  for (const t of [albedo, normal]) {
    // u is metres along the hull; one grain tile covers about seven of them, so
    // the figure never visibly repeats over the length of the boat.
    t.repeat.set(0.14, 1)
    t.needsUpdate = true
  }

  const m = new MeshPhysicalMaterial({
    color: new Color(0xffffff),
    map: albedo,
    normalMap: normal,
    roughnessMap: shared.waterlineRoughness,
    roughness: 1, // scaled by the map; the map holds the wet->dry ramp
    metalness: 0,
    clearcoat: 0.32,
    clearcoatRoughness: 0.2,
    envMapIntensity: B.hullEnvIntensity * 0.75,
  })
  m.normalScale.set(0.35, 0.35)
  return m
}

// The antifoul and enamel material factories that used to live here (oxblood
// bottom paint, boot-stripe and cove-line enamel) are gone with the two-tone
// scheme. If the banded hull is ever wanted back, they are one revert away in
// git rather than dead code sitting here looking authoritative.

export const buildHullShell = (): Group => {
  const shell = new Group()

  // Topsides as ONE surface through the knuckle, so the tumblehome is a fair
  // curve rather than a stack of creased bands. The surface's own v (0 at the
  // boot, 1 at the sheer) is the axis the wet-band roughness ramp rides.
  shell.add(
    new Mesh(loftSurface([railSheer, railKnuckle, railWet, railBootTop]), topsideMaterial()),
  )

  // ONE hull colour, top to keel.
  //
  // The classic scheme this replaces — varnished topsides, dark boot stripe,
  // oxblood antifoul, gilt cove line — is correct for a real bright-finished
  // boat, but at the sizes this hull is actually seen at the four bands read as
  // muddy horizontal striping rather than as detail. The geometry stays (the
  // boot and cove bands still stand proud, so they still catch light as
  // relief); only their materials collapse onto the topside varnish.
  shell.add(new Mesh(loftBand(railBootTop, railBootBot, 0.55, 0.004), topsideMaterial()))

  shell.add(new Mesh(loftSurface([railBootBot, railKeel]), topsideMaterial()))

  const t = transomPanels()
  shell.add(new Mesh(t.upper, topsideMaterial()))
  shell.add(new Mesh(t.bottom, topsideMaterial()))

  // Toe rail: a low varnished lip standing just inboard of the sheer, and the
  // rubbing strake below it. Between them they give the deck edge a real
  // thickness — without one, the hull ends in an infinitely thin paper edge.
  shell.add(
    new Mesh(
      loftBand(
        (s) => ({ hb: s[1] - 0.02, y: s[4] + 0.085 }),
        (s) => ({ hb: s[1] + 0.012, y: s[4] }),
        0.55,
        0.002,
      ),
      topsideMaterial(),
    ),
  )

  // Cove stripe: a thin gilt accent scribed along the upper topsides just below
  // the sheer — the classic detail that gives a hull its sheer-line "lift".
  shell.add(
    new Mesh(
      loftBand(
        (s) => ({ hb: s[1] * 0.99, y: s[4] - 0.115 }),
        (s) => ({ hb: s[1] * 0.99, y: s[4] - 0.145 }),
        0.55,
        0.006,
      ),
      topsideMaterial(),
    ),
  )

  return shell
}

/**
 * Keel fin and ballast bulb. Mostly below the waterline, but they carry the
 * silhouette the instant the camera dips — and a boat with nothing under it
 * reads as a paper cutout laid on the sea.
 */
export const buildKeel = (): Group => {
  const g = new Group()
  // Appendages match the hull for the same reason the bands do: a dark keel
  // under a varnished hull re-introduces exactly the two-tone read that was
  // just removed, and in this water the keel is visible through the surface.
  const antifoul = topsideMaterial()

  // A foil, not a plank: elliptical in section, tapering in chord and thickness
  // toward the tip the way a fin keel does.
  const fin = new Mesh(new CylinderGeometry(0.11, 0.085, 1.55, 14), antifoul)
  fin.scale.set(1, 1, 7.2) // stretch the circular section into a long chord
  fin.position.set(0, -1.02, 0.25)
  g.add(fin)

  const bulb = new Mesh(new CylinderGeometry(0.15, 0.09, 1.55, 14), antifoul)
  bulb.rotation.x = Math.PI / 2
  bulb.scale.set(1, 1, 0.72)
  bulb.position.set(0, -1.82, 0.32)
  g.add(bulb)

  return g
}
