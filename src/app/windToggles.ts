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
  { layer: 'arrows', label: 'Wind arrows' },
  { layer: 'telltales', label: 'Telltales' },
  { layer: 'particles', label: 'Wind field' },
]
