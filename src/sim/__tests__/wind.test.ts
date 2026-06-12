import { describe, expect, it } from 'vitest'
import { initialState } from '../integrator'
import { apparentWind, trueWindAngle, windVelocity } from '../wind'
import { toRad } from '../vec'

const env = (windSpeedMs: number, windFromDeg: number) => ({
  windSpeedMs,
  windFromRad: toRad(windFromDeg),
})

describe('wind math', () => {
  it('wind FROM north blows toward the south', () => {
    const v = windVelocity(env(6, 0))
    expect(v.x).toBeCloseTo(0, 10)
    expect(v.y).toBeCloseTo(-6, 10)
  })

  it('true wind angle is signed: wind from starboard is positive', () => {
    // Wind from north, boat heading west (-90deg): wind comes over the starboard side.
    const starboardState = initialState({ heading: toRad(-90) })
    expect(trueWindAngle(starboardState, env(6, 0))).toBeCloseTo(toRad(90), 10)

    // Boat heading east (+90deg): wind over the port side.
    const portState = initialState({ heading: toRad(90) })
    expect(trueWindAngle(portState, env(6, 0))).toBeCloseTo(toRad(-90), 10)
  })

  it('sailing upwind strengthens the apparent wind, downwind weakens it', () => {
    const upwind = apparentWind(initialState({ heading: 0, u: 2 }), env(6, 0))
    const downwind = apparentWind(initialState({ heading: toRad(180), u: 2 }), env(6, 0))
    expect(upwind.speed).toBeCloseTo(8, 10)
    expect(downwind.speed).toBeCloseTo(4, 10)
  })

  it('apparent wind moves forward of true wind when reaching', () => {
    // Wind from north, boat heading west at speed: true wind at +90, apparent forward of it.
    const state = initialState({ heading: toRad(-90), u: 3 })
    const aw = apparentWind(state, env(6, 0))
    const twa = trueWindAngle(state, env(6, 0))
    expect(Math.abs(aw.angleRad)).toBeLessThan(Math.abs(twa))
    expect(aw.angleRad).toBeGreaterThan(0) // still from starboard
    expect(aw.speed).toBeCloseTo(Math.hypot(6, 3), 6)
  })

  it('stationary boat sees true wind as apparent wind', () => {
    const state = initialState({ heading: toRad(45) })
    const aw = apparentWind(state, env(5, 0))
    expect(aw.speed).toBeCloseTo(5, 10)
    expect(aw.angleRad).toBeCloseTo(toRad(-45), 10)
  })
})
