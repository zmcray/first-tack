import type { WindLayer, WindVizHandles } from '../render/windViz'

/**
 * The wind-cue toggles, in display order (Mayer's coherence principle: default
 * minimal, add layers as needed). Kept in its own module (not Hud.tsx) so the
 * component file exports only components (react-refresh), and so a unit test can
 * assert this list only surfaces real WindLayer members.
 *
 * The masthead readout and world arrows answer different questions: the HUD
 * gives boat-relative angle/speed, while the scene arrow stays world-anchored so
 * a learner can see the boat turn under a steady breeze.
 *
 * NOTE: `arrows` (true wind) is deliberately ABSENT from this list. It is forced
 * on in DEFAULT_WIND_LAYERS and has no control, because every other reading on
 * screen is relative to where the wind is coming from — hiding it left a sailor
 * with nothing to steer by. Layers listed here are genuinely optional clutter.
 */
export const WIND_LAYERS: ReadonlyArray<{ readonly layer: WindLayer; readonly label: string }> = [
  { layer: 'wedge', label: 'No-go zone' },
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

/**
 * Replay stored HUD toggle state onto a freshly-created windViz handle. SimCanvas
 * calls this after the initial scene build and again after WebGL context restore,
 * when a new windViz starts from defaults but should inherit the user's toggles.
 */
export const applyWindLayers = (
  windViz: WindVizHandles,
  layers: Record<WindLayer, boolean>,
): void => {
  for (const layer of Object.keys(layers) as WindLayer[]) {
    windViz.setLayer(layer, layers[layer])
  }
}
