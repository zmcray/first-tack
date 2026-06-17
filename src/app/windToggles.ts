import type { WindLayer } from '../render/windViz'

/**
 * The wind-cue toggles, in display order ... one control per windViz layer so a
 * learner can dial feedback up or down (Mayer's coherence principle: default
 * minimal, add layers as needed). Kept in its own module (not Hud.tsx) so the
 * component file exports only components (react-refresh), and so a unit test can
 * assert this list stays in lockstep with the WindLayer union.
 */
export const WIND_LAYERS: ReadonlyArray<{ readonly layer: WindLayer; readonly label: string }> = [
  { layer: 'wedge', label: 'No-go zone' },
  { layer: 'arrows', label: 'True wind' },
  { layer: 'apparent', label: 'Apparent wind' },
  { layer: 'telltales', label: 'Telltales' },
  { layer: 'particles', label: 'Wind field' },
]

/**
 * Pure toggle reducer: flip one layer, return the next state. Extracted from the
 * SimCanvas handler so the flip is unit-testable and so the React state updater
 * stays pure (the imperative windViz.setLayer side effect lives in the handler,
 * not inside setState ... which StrictMode double-invokes).
 */
export const toggleWindLayer = (
  current: Record<WindLayer, boolean>,
  layer: WindLayer,
): Record<WindLayer, boolean> => ({ ...current, [layer]: !current[layer] })
