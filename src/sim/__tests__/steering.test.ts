import { describe, expect, it } from 'vitest'
import { rudderForce, netForces } from '../forces'
import { initialState } from '../integrator'
import { DEFAULT_PARAMS } from '../params'
import { createSimulator } from '../index'
import { toRad, wrapAngle } from '../vec'

/**
 * The steering-feel contract (physics feel pass): the rudder is a foil in the
 * local flow and the sails carry real helm balance. These pin the behaviors
 * that make the boat feel like a boat rather than an arcade turn-rate dial.
 */
describe('steering feel', () => {
  it('does not absorb centered-rudder force into hidden helm-trim memory', () => {
    const state = initialState({ u: 2, v: 0.15 })
    const net = netForces(
      state,
      { rudder: 0, mainSheet: 0.5, jibSheet: 0.5 },
      { speed: 0, angleRad: 0 },
      DEFAULT_PARAMS,
    )

    expect(net.trimTargetMoment).toBe(0)
  })

  it('has physical yaw damping from separated fore/aft resistance stations', () => {
    const physicalOnly = {
      ...DEFAULT_PARAMS,
      rudderAreaM2: 0,
      helmHoldYawDamp: 0,
      yawDampLinear: 0,
      yawDampQuad: 0,
    }
    const controls = { rudder: 0, mainSheet: 0.5, jibSheet: 0.5 }
    const apparent = { speed: 0, angleRad: 0 }
    const slow = netForces(initialState({ u: 0.75, r: 0.12 }), controls, apparent, physicalOnly)
    const fast = netForces(initialState({ u: 3, r: 0.12 }), controls, apparent, physicalOnly)

    expect(slow.moment).toBeLessThan(0)
    expect(fast.moment).toBeLessThan(slow.moment)
  })

  it('eases helm-hold damping smoothly through the old 20% cutoff', () => {
    const assistOnly = {
      ...DEFAULT_PARAMS,
      rudderAreaM2: 0,
      yawDampLinear: 0,
      yawDampQuad: 0,
    }
    const state = initialState({ r: 0.15 })
    const apparent = { speed: 0, angleRad: 0 }
    const at = (rudder: number) =>
      netForces(state, { rudder, mainSheet: 0.5, jibSheet: 0.5 }, apparent, assistOnly).moment
    const leftStep = Math.abs(at(0.2) - at(0.19))
    const rightStep = Math.abs(at(0.21) - at(0.2))

    expect(leftStep).toBeGreaterThan(0)
    expect(rightStep).toBeGreaterThan(leftStep * 0.5)
    expect(rightStep).toBeLessThan(leftStep * 2)
  })

  it('rudder authority grows with boat speed', () => {
    const slow = rudderForce(initialState({ u: 1 }), 0.5, DEFAULT_PARAMS)
    const fast = rudderForce(initialState({ u: 3 }), 0.5, DEFAULT_PARAMS)
    expect(Math.abs(fast.moment)).toBeGreaterThan(4 * Math.abs(slow.moment))
    expect(rudderForce(initialState({ u: 0 }), 1, DEFAULT_PARAMS).moment).toBe(0)
  })

  it('a hard-over rudder brakes the boat (steering has a cost)', () => {
    const state = initialState({ u: 3 })
    const controls = { mainSheet: 0.5, jibSheet: 0.5 }
    const apparent = { speed: 0, angleRad: 0 } // becalmed: isolate hydrodynamics
    const straight = netForces(state, { ...controls, rudder: 0 }, apparent, DEFAULT_PARAMS)
    const hardOver = netForces(state, { ...controls, rudder: 1 }, apparent, DEFAULT_PARAMS)
    expect(hardOver.force.x).toBeLessThan(straight.force.x - 50)
  })

  it('hard-over stalls the blade: past ~60% helm, more rudder buys little', () => {
    const state = initialState({ u: 3 })
    const half = Math.abs(rudderForce(state, 0.6, DEFAULT_PARAMS).moment)
    const full = Math.abs(rudderForce(state, 1.0, DEFAULT_PARAMS).moment)
    expect(full).toBeLessThan(1.35 * half)
  })

  it('sternway reverses the helm, like backing out of irons', () => {
    const ahead = rudderForce(initialState({ u: 1 }), 0.6, DEFAULT_PARAMS)
    const astern = rudderForce(initialState({ u: -0.6 }), 0.6, DEFAULT_PARAMS)
    expect(ahead.moment).toBeGreaterThan(0)
    expect(astern.moment).toBeLessThan(0)
  })

  it('fore/aft resistance still damps yaw while making sternway', () => {
    const physicalOnly = {
      ...DEFAULT_PARAMS,
      rudderAreaM2: 0,
      helmHoldYawDamp: 0,
      yawDampLinear: 0,
      yawDampQuad: 0,
    }
    const net = netForces(
      initialState({ u: -0.8, r: 0.12 }),
      { rudder: 0, mainSheet: 0.5, jibSheet: 0.5 },
      { speed: 0, angleRad: 0 },
      physicalOnly,
    )
    expect(net.moment).toBeLessThan(0)
  })

  it('helm balance is transient: a trim CHANGE swings the bow, then the helm trims out', () => {
    // Close-hauled (sail lead is strongest upwind), wind from starboard,
    // rudder locked amidships. Settle at one trim, then change it: the bow
    // must respond to the CHANGE (sail lead is real) but the boat must not
    // keep turning forever (helmTrim absorbs the steady moment — the
    // free-sail course-keeping contract).
    const sim = createSimulator({
      initial: { heading: toRad(50), u: 2 },
      env: { windSpeedMs: 9, windFromRad: 0 },
      controls: { rudder: 0, mainSheet: 0.9, jibSheet: 0.9 },
    })
    sim.stepN(20 * 60) // settle: helmTrim absorbs the balanced-trim moment
    const settled = sim.state.heading
    // Ease the jib alone: the forward CE unloads, the main's aft lead
    // dominates -> the bow rounds up toward the wind.
    sim.setControls({ rudder: 0, mainSheet: 0.9, jibSheet: 0.1 })
    sim.stepN(5 * 60)
    const swung = wrapAngle(sim.state.heading - settled)
    expect(swung).toBeLessThan(-toRad(2)) // the change steered, toward the wind
  })

  it('course keeping: steady helm + steady trim -> steady heading', () => {
    const sim = createSimulator({
      initial: { heading: toRad(90), u: 2 },
      env: { windSpeedMs: 6, windFromRad: 0 },
      controls: { rudder: 0, mainSheet: 0.5, jibSheet: 0.5 },
    })
    sim.stepN(15 * 60) // settle transients (speed, heel, helmTrim)
    const settled = sim.state.heading
    sim.stepN(60 * 60) // a hands-off minute
    expect(Math.abs(wrapAngle(sim.state.heading - settled))).toBeLessThan(toRad(2))
  })
})
