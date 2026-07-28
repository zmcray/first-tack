import { BoxGeometry, Color, DoubleSide, Group, MeshBasicMaterial } from 'three'
import { RENDER_PARAMS } from '../renderParams'
import { buildDeck } from './deck'
import { buildCrew, buildDeckHardware, buildGuardrails, buildRunningRigging } from './fittings'
import { buildHullShell, buildKeel } from './hull'
import { buildJibRig, buildMainRig, buildMast, buildRudder, buildStandingRigging } from './rig'
import type { BoatRig } from './rigContract'

/**
 * A warm, believable small keelboat (~J/24 scale) assembled entirely from
 * Three.js geometry. This module is deliberately thin: it owns the node
 * hierarchy and nothing else, so hull form, deck detail, rig and sailcloth can
 * each be worked on independently in their own module.
 *
 * LOCAL frame (matches frameAdapter / the rest of the project):
 *   bow toward -Z, stern toward +Z, starboard +X, port -X, up +Y, waterline y=0.
 *
 *        masthead (+10.5)
 *           |
 *           |  ╲ mainsail
 *  jib ◿    |   ╲
 *      ╲    |    ╲___ boom ──► aft (+Z)
 *   ____╲___|________________
 *  / bow(-Z)  deck (y≈0.7)  stern(+Z) ╲   rudder pivot (0,-0.2,+3.2)
 *  ╲___ topside ______ boot _________╱     │ blade hangs down (-Y)
 *            ▼ keel fin (-Y)
 */
export const createProceduralSloop = (): BoatRig => {
  const P = RENDER_PARAMS.palette
  const root = new Group()
  const yaw = new Group()
  const heel = new Group()
  root.add(yaw)
  yaw.add(heel)

  const telltaleGeometry = new BoxGeometry(0.03, 0.05, 0.42)
  const telltaleMaterials = {
    port: new MeshBasicMaterial({ color: new Color(P.portRed), side: DoubleSide }),
    starboard: new MeshBasicMaterial({ color: new Color(P.starboardGreen), side: DoubleSide }),
  }

  // Everything static gathers under one named group, because the rig contract
  // wants a single `hull` node and the renderer never animates any of it.
  const hull = new Group()
  hull.name = 'hull'
  hull.add(
    buildHullShell(),
    buildDeck(),
    buildGuardrails(),
    buildDeckHardware(),
    buildRunningRigging(),
    buildCrew(),
    buildKeel(),
  )
  heel.add(hull)

  const { mast, mastheadMount, detail } = buildMast()
  heel.add(mast, mastheadMount, detail, buildStandingRigging())

  const { boom, main } = buildMainRig(telltaleGeometry, telltaleMaterials)
  heel.add(boom)

  const { jibMount, jib, headsail } = buildJibRig(telltaleGeometry, telltaleMaterials)
  heel.add(jibMount)

  const rudder = buildRudder()
  heel.add(rudder)

  return {
    root,
    yaw,
    heel,
    mastheadMount,
    boom,
    jib,
    rudder,
    mainsail: main.mesh,
    jibSail: headsail.mesh,
    sails: { main: main.handle, jib: headsail.handle },
  }
}
