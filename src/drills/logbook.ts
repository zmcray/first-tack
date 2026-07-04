import type { Drill } from './schema'

/** Sim default wind when a scenario doesn't override it (sim/index.ts DEFAULT_ENV). */
const DEFAULT_WIND_MS = 6
const KNOTS_PER_MS = 1.9438444924406046

/** Log-entry date line, e.g. "4 Jul 2026". */
export const logDateLine = (at = new Date()): string =>
  at.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })

/** Conditions line in the instrument voice, e.g. "Wind 12 kn from 045°". */
export const logConditionsLine = (drill: Drill): string => {
  const windMs = drill.scenario.env?.windSpeedMs ?? DEFAULT_WIND_MS
  const fromRad = drill.scenario.env?.windFromRad ?? 0
  const fromDeg = ((Math.round((fromRad * 180) / Math.PI) % 360) + 360) % 360
  return `Wind ${Math.round(windMs * KNOTS_PER_MS)} kn from ${String(fromDeg).padStart(3, '0')}°`
}
