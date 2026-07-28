import { describe, expect, it } from 'vitest'
import { createSimulator, initialState } from '../../../sim'
import { headingToThreeYaw, heelToThreeRoll, simPositionToThree } from '../../frameAdapter'
import { createBoatView, type BoatView } from '../boatView'
import { createProceduralSloop } from '../proceduralSloop'

const MAX_RUDDER = 0.6109 // ~35 deg, DEFAULT_PARAMS.maxRudderRad

/** Signed leeward camber the renderer last handed the mainsail. */
const mainFill = (view: BoatView): number => view.rig.sails!.main.shape.fill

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
    // The authoritative pose is the rest angle; continuous flow-severity may
    // add at most the small configured spar rattle around it.
    expect(Math.abs(view.rig.boom.rotation.y - frame.rig.mainBoomRad)).toBeLessThan(0.031)
    expect(Math.abs(view.rig.jib.rotation.y - frame.rig.jibBoomRad)).toBeLessThan(0.031)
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

  it('bellies the sail to leeward — the fill sign follows the tack', () => {
    const view = createBoatView(createProceduralSloop())

    // Wind over the port bow → boom + sail to starboard (leeward).
    const stbd = createSimulator({
      initial: { heading: Math.PI / 2 },
      env: { windFromRad: 0, windSpeedMs: 6 },
      controls: { rudder: 0, mainSheet: 0.5, jibSheet: 0.5 },
    })
    stbd.stepN(120)
    const stbdFrame = stbd.frame()
    view.update(stbd.state, stbdFrame, stbd.controls, MAX_RUDDER)
    expect(stbdFrame.rig.mainBoomRad).toBeGreaterThan(0)
    expect(mainFill(view)).toBeGreaterThan(0) // belly to +X (starboard)
    expect(view.rig.sails!.jib.shape.fill).toBeGreaterThan(0)

    // Mirror the situation: wind over the starboard bow → boom + sail to port.
    const port = createSimulator({
      initial: { heading: Math.PI / 2 },
      env: { windFromRad: Math.PI, windSpeedMs: 6 },
      controls: { rudder: 0, mainSheet: 0.5, jibSheet: 0.5 },
    })
    port.stepN(120)
    const portFrame = port.frame()
    view.update(port.state, portFrame, port.controls, MAX_RUDDER)
    expect(portFrame.rig.mainBoomRad).toBeLessThan(0)
    expect(mainFill(view)).toBeLessThan(0) // belly throws cleanly to −X
    expect(view.rig.sails!.jib.shape.fill).toBeLessThan(0)
  })

  it('twists the head off to leeward, and opens it further as the sheet is eased', () => {
    // Twist is the cue no rigid mesh can express, so it is the one worth
    // pinning: a hard-sheeted sail stands nearly straight, an eased one falls
    // open at the head.
    const hard = createSimulator({
      initial: { heading: Math.PI / 2 },
      env: { windFromRad: 0, windSpeedMs: 6 },
      controls: { rudder: 0, mainSheet: 1, jibSheet: 1 },
    })
    hard.stepN(120)
    const hardView = createBoatView(createProceduralSloop())
    hardView.update(hard.state, hard.frame(), hard.controls, MAX_RUDDER)
    const hardTwist = hardView.rig.sails!.main.shape.twistRad

    const eased = createSimulator({
      initial: { heading: Math.PI / 2 },
      env: { windFromRad: 0, windSpeedMs: 6 },
      controls: { rudder: 0, mainSheet: 0.15, jibSheet: 0.15 },
    })
    eased.stepN(120)
    const easedView = createBoatView(createProceduralSloop())
    easedView.update(eased.state, eased.frame(), eased.controls, MAX_RUDDER)

    expect(hardTwist).toBeGreaterThan(0)
    expect(easedView.rig.sails!.main.shape.twistRad).toBeGreaterThan(hardTwist)
  })

  it('keeps the draft inside the range a real sail can hold', () => {
    const view = createBoatView(createProceduralSloop())
    for (const sheet of [0, 0.5, 1]) {
      for (const wind of [1, 8, 25]) {
        const sim = createSimulator({
          initial: { heading: Math.PI / 2 },
          env: { windFromRad: 0, windSpeedMs: wind },
          controls: { rudder: 0, mainSheet: sheet, jibSheet: sheet },
        })
        sim.stepN(120)
        view.update(sim.state, sim.frame(), sim.controls, MAX_RUDDER)
        const draft = view.rig.sails!.main.shape.draftPos
        expect(draft).toBeGreaterThanOrEqual(0.3)
        expect(draft).toBeLessThanOrEqual(0.58)
      }
    }
  })

  it('keeps a powered downwind frame filled instead of visually becalmed', () => {
    // MCR-234 regression: an east-ish heading with wind from the west is moving
    // well, so the sails must read filled, not collapsed on the centerline.
    const sim = createSimulator({
      initial: { heading: (83 * Math.PI) / 180 },
      env: { windFromRad: (270 * Math.PI) / 180, windSpeedMs: 8.7 },
      controls: { rudder: 0, mainSheet: 0.5, jibSheet: 0.5 },
    })
    sim.stepN(120)
    const frame = sim.frame()
    const view = createBoatView(createProceduralSloop())
    view.update(sim.state, frame, sim.controls, MAX_RUDDER)

    expect(frame.luffing).toBe(false)
    expect(Math.abs(frame.rig.mainBoomRad)).toBeGreaterThan(0.5)
    expect(Math.abs(mainFill(view))).toBeGreaterThan(0.9)
    expect(Math.abs(view.rig.sails!.jib.shape.fill)).toBeGreaterThan(0.9)
  })

  it('flutters the sail belly while luffing — near-flat, oscillating with sim time', () => {
    const sim = createSimulator({
      initial: { heading: (50 * Math.PI) / 180 },
      env: { windFromRad: 0, windSpeedMs: 7 },
      controls: { rudder: 0, mainSheet: 0, jibSheet: 0 },
    })
    sim.stepN(60)
    const frame = sim.frame()
    const view = createBoatView(createProceduralSloop())
    view.update(sim.state, frame, sim.controls, MAX_RUDDER)
    expect(frame.luffing).toBe(true)

    const fillOf = (): number => Math.abs(mainFill(view))
    // Flogging canvas: a small residual belly, well short of powered-up (1.0).
    const a = fillOf()
    expect(a).toBeLessThan(0.5)
    // ...and it MOVES: a later sim instant lands elsewhere in the flutter cycle.
    view.update({ ...sim.state, t: sim.state.t + 0.05 }, frame, sim.controls, MAX_RUDDER)
    expect(Math.abs(fillOf() - a)).toBeGreaterThan(1e-3)
  })

  it('progressively loses cloth pressure as flow detaches before a full luff', () => {
    const sim = createSimulator({
      initial: { heading: Math.PI / 2 },
      env: { windFromRad: 0, windSpeedMs: 7 },
      controls: { rudder: 0, mainSheet: 0.65, jibSheet: 0.65 },
    })
    sim.stepN(60)
    const frame = sim.frame()
    const view = createBoatView(createProceduralSloop())
    const mainScale = (): number => Math.abs(mainFill(view))

    const drawing = {
      ...frame,
      net: { ...frame.net, main: { ...frame.net.main, attachment: 1, luffSeverity: 0, stallSeverity: 0 } },
    }
    view.update(sim.state, drawing, sim.controls, MAX_RUDDER)
    const full = mainScale()

    const softLuff = {
      ...frame,
      net: { ...frame.net, main: { ...frame.net.main, attachment: 0.25, luffSeverity: 0.65, stallSeverity: 0 } },
    }
    view.update(sim.state, softLuff, sim.controls, MAX_RUDDER)
    expect(mainScale()).toBeLessThan(full * 0.7)
    expect(mainScale()).toBeGreaterThan(0)
  })

  it('keeps cloth fill continuous across the boolean luff threshold', () => {
    const sim = createSimulator({ initial: { heading: Math.PI / 2 } })
    const frame = sim.frame()
    const state = { ...sim.state, t: 0 }
    const view = createBoatView(createProceduralSloop())
    const mainScale = (): number => Math.abs(mainFill(view))
    const flow = { ...frame.net.main, attachment: 0.1, luffSeverity: 0.9, stallSeverity: 0 }

    view.update(
      state,
      { ...frame, net: { ...frame.net, main: { ...flow, luffing: false } } },
      sim.controls,
      MAX_RUDDER,
    )
    const justDrawing = mainScale()
    view.update(
      state,
      { ...frame, net: { ...frame.net, main: { ...flow, luffing: true } } },
      sim.controls,
      MAX_RUDDER,
    )

    expect(mainScale()).toBeCloseTo(justDrawing, 12)
  })

  it('loosens cloth progressively from stall severity even at equal pressure', () => {
    const sim = createSimulator({ initial: { heading: Math.PI / 2 } })
    const frame = sim.frame()
    const state = { ...sim.state, t: 0 }
    const view = createBoatView(createProceduralSloop())
    const mainScale = (): number => Math.abs(mainFill(view))
    const flow = {
      ...frame.net.main,
      alpha: 0.6,
      attachment: 0.4,
      luffing: false,
      luffSeverity: 0,
    }

    view.update(
      state,
      { ...frame, net: { ...frame.net, main: { ...flow, stallSeverity: 0 } } },
      sim.controls,
      MAX_RUDDER,
    )
    const attached = mainScale()
    view.update(
      state,
      { ...frame, net: { ...frame.net, main: { ...flow, stallSeverity: 1 } } },
      sim.controls,
      MAX_RUDDER,
    )

    expect(mainScale()).toBeLessThan(attached * 0.5)
  })

  it('adds subtle deterministic heave and pitch as chop builds', () => {
    const sim = createSimulator()
    const view = createBoatView(createProceduralSloop())
    const state = initialState({ t: 1.37, u: 2.4 })
    view.update(state, sim.frame(), sim.controls, MAX_RUDDER, 0)
    const calmHeave = Math.abs(view.rig.root.position.y)
    const calmPitch = Math.abs(view.rig.heel.rotation.x)
    view.update(state, sim.frame(), sim.controls, MAX_RUDDER, 1)
    expect(Math.abs(view.rig.root.position.y)).toBeGreaterThan(calmHeave)
    expect(Math.abs(view.rig.heel.rotation.x)).toBeGreaterThan(calmPitch)
  })

  it('collapses the belly head-to-wind, so a tack luffs near-flat instead of staying inflated', () => {
    // Boom pinned near centerline (in irons): whichever twin shows may carry a
    // small flutter belly, but never a powered-up one.
    const view = createBoatView(createProceduralSloop())
    const sim = createSimulator()
    const frame = sim.frame()
    const headToWind = { ...frame, rig: { mainBoomRad: 0, jibBoomRad: 0 } }
    view.update(sim.state, headToWind, sim.controls, MAX_RUDDER)
    expect(Math.abs(mainFill(view))).toBeLessThan(0.35) // flutter amplitude, not full draft
    expect(Math.abs(view.rig.sails!.jib.shape.fill)).toBeLessThan(0.35)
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
