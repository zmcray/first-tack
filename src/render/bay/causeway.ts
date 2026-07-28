import { Mesh } from 'three'
import {
  CAUSEWAY_ARCH_HALF_SPAN,
  CAUSEWAY_ARCH_X,
  CAUSEWAY_X,
  CAUSEWAY_Z,
  SKIRT_M,
} from './geography'
import type { BayMaterials } from './materials'
import { createMeshwork, pushBox } from './meshwork'
import { BAY_HUES, rangeGraded } from './palette'

/**
 * The Rickenbacker Causeway, closing the bay's northern edge.
 *
 * It earns its place for a compositional reason rather than a scenic one. With
 * only a west shore and an east shore, the bay reads as a channel between two
 * walls and the eye runs straight out of the frame to the north. A low line
 * across that gap turns the same geometry into an enclosed basin, which is what
 * Biscayne Bay feels like to sail — protected water, land visible on three
 * sides. It is also the reason the bay is such a consistent venue, so it is not
 * decoration.
 *
 * Almost all of it is a flat deck a few metres off the water. The one feature is
 * the high span over the channel, and the piers under it: a long horizontal line
 * broken by a single shallow arch is instantly a bridge, whereas an unbroken
 * line is a wall.
 */

/** Deck height (m) at the low approaches, and at the crown of the high span. */
const APPROACH_M = 5.5
const CROWN_M = 27
/** Pier spacing (m). At this range it is the piers, not the deck, that read. */
const PIER_SPACING_M = 78

/** Deck height at a given X: flat approaches, cosine arch over the channel. */
const deckHeight = (x: number): number => {
  const offset = Math.abs(x - CAUSEWAY_ARCH_X)
  if (offset > CAUSEWAY_ARCH_HALF_SPAN) return APPROACH_M
  const t = offset / CAUSEWAY_ARCH_HALF_SPAN
  return APPROACH_M + (CROWN_M - APPROACH_M) * 0.5 * (1 + Math.cos(t * Math.PI))
}

export const createCauseway = (materials: BayMaterials): Mesh => {
  const mesh = createMeshwork()
  // Graded at the causeway's own standoff, which is its nearest point; the ends
  // run out to three kilometres and the haze thins them on its own.
  const [deck, pier] = rangeGraded([BAY_HUES.causeway, BAY_HUES.causeway], Math.abs(CAUSEWAY_Z), 0.92)

  const [x0, x1] = CAUSEWAY_X
  const spans = Math.round((x1 - x0) / PIER_SPACING_M)
  for (let i = 0; i < spans; i++) {
    const a = x0 + (i * (x1 - x0)) / spans
    const b = x0 + ((i + 1) * (x1 - x0)) / spans
    const mid = (a + b) / 2
    const top = deckHeight(mid)

    // One box per span rather than one long box, so the deck follows the arch as
    // a chain of short chords instead of ramping in a single straight line.
    pushBox(mesh, {
      x: mid,
      z: CAUSEWAY_Z,
      halfWidth: (b - a) / 2 + 1,
      halfDepth: 9,
      base: top - 2.6,
      top,
      side: deck,
    })
    pushBox(mesh, {
      x: a,
      z: CAUSEWAY_Z,
      halfWidth: 3.2,
      halfDepth: 6,
      base: SKIRT_M,
      top: top - 2.6,
      side: pier,
    })
  }

  const built = new Mesh(mesh.build(), materials.land)
  built.name = 'rickenbacker-causeway'
  return built
}
