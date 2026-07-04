import type { Environment } from './types'
import { clamp, wrapAngle } from './vec'

export type ConditionsMode = 'steady' | 'varied'

export interface ConditionSample {
  readonly mode: ConditionsMode
  readonly environment: Environment
  /** 0 = glassy baseline, 1 = visibly choppy. Render-only signal. */
  readonly chop: number
  /** Multiplier applied to the base true wind speed. */
  readonly gustFactor: number
  /** Signed wind-direction shift added to the base wind-from angle. */
  readonly shiftRad: number
}

const variedGustFactor = (t: number): number =>
  clamp(1 + 0.18 * Math.sin(t / 4.8) + 0.11 * Math.sin(t / 1.9 + 0.7), 0.72, 1.35)

const variedShiftRad = (t: number): number =>
  (Math.PI / 180) * (9 * Math.sin(t / 18 + 0.4) + 4 * Math.sin(t / 5.7))

const variedChop = (t: number, gustFactor: number): number =>
  clamp(0.32 + 0.22 * Math.sin(t / 6.4 + 1.1) + 0.18 * Math.sin(t / 2.7) + (gustFactor - 1) * 0.6, 0, 1)

export const sampleConditions = (
  mode: ConditionsMode,
  baseEnvironment: Environment,
  tSeconds: number,
): ConditionSample => {
  if (mode === 'steady') {
    return {
      mode,
      environment: baseEnvironment,
      chop: 0,
      gustFactor: 1,
      shiftRad: 0,
    }
  }

  const gustFactor = variedGustFactor(tSeconds)
  const shiftRad = variedShiftRad(tSeconds)
  return {
    mode,
    environment: {
      windSpeedMs: Math.max(0, baseEnvironment.windSpeedMs * gustFactor),
      windFromRad: wrapAngle(baseEnvironment.windFromRad + shiftRad),
    },
    chop: variedChop(tSeconds, gustFactor),
    gustFactor,
    shiftRad,
  }
}
