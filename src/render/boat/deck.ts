import { BoxGeometry, Group, Mesh } from 'three'
import { RENDER_PARAMS } from '../renderParams'
import { deckSurface } from './hullLines'
import { brightwork, glass, paint, painted } from './materials'

const P = RENDER_PARAMS.palette

/**
 * Everything the crew stands on or sits in: the side decks, the cabin trunk
 * with its window band, and the cockpit well framed by its coaming. Kept apart
 * from the shell because the deck is where detail earns its keep — the helm
 * camera sits in the middle of it.
 */
export const buildDeck = (): Group => {
  const deck = new Group()

  deck.add(new Mesh(deckSurface(), painted(P.creamDeck, 0.6)))

  // Cabin trunk forward of the cockpit, with a smoked window band.
  const cabin = new Mesh(new BoxGeometry(1.15, 0.34, 2.4), painted(P.cabinCream))
  cabin.position.set(0, 0.9, -0.6)
  deck.add(cabin)
  const windows = new Mesh(new BoxGeometry(1.17, 0.13, 1.7), glass())
  windows.position.set(0, 0.95, -0.6)
  deck.add(windows)

  // Cockpit: a varnished coaming framing a dark recessed well aft.
  const coaming = new Mesh(new BoxGeometry(1.08, 0.1, 1.95), brightwork())
  coaming.position.set(0, 0.75, 1.5)
  deck.add(coaming)
  const well = new Mesh(new BoxGeometry(0.9, 0.26, 1.75), paint(P.tar))
  well.position.set(0, 0.66, 1.5)
  deck.add(well)

  return deck
}
