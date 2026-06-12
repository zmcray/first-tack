import { createSimulator, type Simulator } from '../index'
import { FIXED_DT } from '../integrator'
import { vmgUpwind } from '../wind'
import { clamp, toRad, wrapAngle } from '../vec'

export const WIND_MS = 6 // ~11.7 kn breeze for the curriculum tests

/**
 * Helmsman: P-D controller holding a compass heading with the rudder.
 * Uses the same physics path as a player; no state is ever written directly.
 */
export const rudderToHold = (targetHeadingRad: number, heading: number, yawRate: number): number =>
  clamp(2.5 * wrapAngle(targetHeadingRad - heading) - 1.5 * yawRate, -1, 1)

/** Steer a live simulator at a target heading for a duration, via the rudder. */
export const holdHeading = (sim: Simulator, targetHeadingRad: number, seconds: number): void => {
  const steps = Math.round(seconds / FIXED_DT)
  for (let i = 0; i < steps; i++) {
    const s = sim.state
    sim.setControls({ rudder: rudderToHold(targetHeadingRad, s.heading, s.r) })
    sim.stepN(1)
  }
}

export interface SteadyResult {
  readonly avgSpeedMs: number
  readonly avgVmgMs: number
  readonly sim: Simulator
}

/**
 * Sail a fixed true wind angle at fixed sheets until (roughly) steady, then
 * average speed over the tail. Wind blows from north; heading = -twa puts
 * the wind at +twa off the bow.
 */
export const sailSteady = (
  twaDeg: number,
  mainSheet: number,
  jibSheet: number,
  seconds = 60,
  tailSeconds = 10,
  windMs = WIND_MS,
): SteadyResult => {
  const targetHeading = -toRad(twaDeg)
  const sim = createSimulator({
    initial: { heading: targetHeading, u: 0.5 },
    env: { windSpeedMs: windMs, windFromRad: 0 },
    controls: { rudder: 0, mainSheet, jibSheet },
  })

  const totalSteps = Math.round(seconds / FIXED_DT)
  const tailSteps = Math.round(tailSeconds / FIXED_DT)
  let speedSum = 0
  let vmgSum = 0

  for (let i = 0; i < totalSteps; i++) {
    const s = sim.state
    sim.setControls({ rudder: rudderToHold(targetHeading, s.heading, s.r) })
    sim.stepN(1)
    if (i >= totalSteps - tailSteps) {
      speedSum += Math.hypot(sim.state.u, sim.state.v)
      vmgSum += vmgUpwindOf(sim)
    }
  }

  return { avgSpeedMs: speedSum / tailSteps, avgVmgMs: vmgSum / tailSteps, sim }
}

const vmgUpwindOf = (sim: Simulator): number => vmgUpwind(sim.state, sim.env)

export interface TrimResult {
  readonly speedMs: number
  readonly vmgMs: number
  readonly mainSheet: number
  readonly jibSheet: number
}

/**
 * Brute-force the best sheet settings for a wind angle. This mirrors how the
 * polar emerges in play: nothing is scripted, the optimum is discovered.
 */
export const bestTrim = (twaDeg: number, seconds = 40, gridPoints = 9): TrimResult => {
  const grid = Array.from({ length: gridPoints }, (_, i) => i / (gridPoints - 1))
  let best: TrimResult = { speedMs: -1, vmgMs: 0, mainSheet: 0, jibSheet: 0 }
  for (const main of grid) {
    for (const jib of grid) {
      const { avgSpeedMs, avgVmgMs } = sailSteady(twaDeg, main, jib, seconds, 8)
      if (avgSpeedMs > best.speedMs) {
        best = { speedMs: avgSpeedMs, vmgMs: avgVmgMs, mainSheet: main, jibSheet: jib }
      }
    }
  }
  return best
}
