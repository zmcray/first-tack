import { describe, expect, it } from 'vitest'
import { createSimulator, initialState } from '../../../sim'
import { headingToThreeYaw, heelToThreeRoll, simPositionToThree } from '../../frameAdapter'
import { createBoatView } from '../boatView'
import { createProceduralSloop } from '../proceduralSloop'

const MAX_RUDDER = 0.6109 // ~35 deg, DEFAULT_PARAMS.maxRudderRad

describe('createBoatView.update', () => {
  it('places the boat in the world via the frame adapter', () => {
    const sim = createSimulator({ initial: { pos: { x: 3, y: 5 } } })
    const view = createBoatView(createProceduralSloop())
    view.update(sim.state, sim.frame(), sim.controls, MAX_RUDDER)
    const [x, y, z] = simPositionToThree({ x: 3, y: 5 })
    expect(view.rig.root.position.x).toBeCloseTo(x, 12)
    expect(view.rig.root.position.y).toBeCloseTo(y, 12)
    expect(view.rig.root.position.z).toBeCloseTo(z, 12) // north -> -Z
  })

  it('drives heading onto the yaw group and heel onto the heel group', () => {
    const state = initialState({ heading: Math.PI / 3, heel: 0.25 })
    const sim = createSimulator()
    const view = createBoatView(createProceduralSloop())
    view.update(state, sim.frame(), sim.controls, MAX_RUDDER)
    expect(view.rig.yaw.rotation.y).toBeCloseTo(headingToThreeYaw(Math.PI / 3), 12)
    expect(view.rig.heel.rotation.z).toBeCloseTo(heelToThreeRoll(0.25), 12)
  })

  it('binds boom and jib to the sim rig pose, not a recomputation', () => {
    const sim = createSimulator({
      initial: { heading: Math.PI / 2 },
      env: { windFromRad: 0, windSpeedMs: 6 },
      controls: { rudder: 0, mainSheet: 0.5, jibSheet: 0.5 },
    })
    sim.stepN(60)
    const frame = sim.frame()
    const view = createBoatView(createProceduralSloop())
    view.update(sim.state, frame, sim.controls, MAX_RUDDER)
    expect(view.rig.boom.rotation.y).toBe(frame.rig.mainBoomRad)
    expect(view.rig.jib.rotation.y).toBe(frame.rig.jibBoomRad)
  })

  it('swings the boom to the same side the sim says is leeward', () => {
    // Heading east, wind from north -> wind over the port bow -> boom to
    // starboard (+X). rig.mainBoomRad is + and boom.rotation.y must match sign.
    const sim = createSimulator({
      initial: { heading: Math.PI / 2 },
      env: { windFromRad: 0, windSpeedMs: 6 },
      controls: { rudder: 0, mainSheet: 0.5, jibSheet: 0.5 },
    })
    sim.stepN(120)
    const frame = sim.frame()
    const view = createBoatView(createProceduralSloop())
    view.update(sim.state, frame, sim.controls, MAX_RUDDER)
    expect(frame.rig.mainBoomRad).toBeGreaterThan(0) // boom to starboard (leeward)
    expect(view.rig.boom.rotation.y).toBeGreaterThan(0) // +rotation.y = aft-end to +X
  })

  it('maps rudder helm directly onto the rudder pivot', () => {
    const sim = createSimulator({ controls: { rudder: 0.5, mainSheet: 0.5, jibSheet: 0.5 } })
    const view = createBoatView(createProceduralSloop())
    view.update(sim.state, sim.frame(), sim.controls, MAX_RUDDER)
    expect(view.rig.rudder.rotation.y).toBeCloseTo(0.5 * MAX_RUDDER, 12)
  })

  it('centers a neutral helm', () => {
    const sim = createSimulator({ controls: { rudder: 0, mainSheet: 0.5, jibSheet: 0.5 } })
    const view = createBoatView(createProceduralSloop())
    view.update(sim.state, sim.frame(), sim.controls, MAX_RUDDER)
    expect(view.rig.rudder.rotation.y).toBeCloseTo(0, 12)
  })
})
