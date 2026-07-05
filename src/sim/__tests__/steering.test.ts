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

  it('helm balance: main alone rounds up, jib alone bears away', () => {
    // Beam reach, wind from starboard (heading 90deg east of a north wind),
    // rudder locked amidships: trim decides where the bow goes.
    const sail = (mainSheet: number, jibSheet: number): number => {
      const sim = createSimulator({
        initial: { heading: toRad(90), u: 2 },
        env: { windSpeedMs: 6, windFromRad: 0 },
        controls: { rudder: 0, mainSheet, jibSheet },
      })
      sim.stepN(12 * 60)
      // Signed change of heading: negative = toward the wind (rounded up).
      return wrapAngle(sim.state.heading - toRad(90))
    }
    const mainOnly = sail(0.5, 0)
    const jibOnly = sail(0, 0.5)
    expect(mainOnly).toBeLessThan(-toRad(1)) // rounds up toward the wind
    expect(jibOnly).toBeGreaterThan(mainOnly + toRad(1)) // jib pulls the bow off relative to main
  })
})
