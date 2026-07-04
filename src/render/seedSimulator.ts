import { createSimulator, type ConditionsMode, type Simulator, type SimulatorOptions } from '../sim'

/**
 * Seeds the simulator into a believable opening state: already under sail, not
 * dead in the water. The sim's default initial state is head-to-wind and stalled
 * (in irons); opening the hero viewport on that would contradict DESIGN.md's
 * "the boat, already under sail" rule. So this starts the boat on a beam reach
 * and PRE-ROLLS the physics ~8 s to steady state before the first frame draws.
 *
 * The player takes the helm from frame one (MCR-170 controls) — this only sets
 * the *opening* pose; steering and trim then drive the boat live. (It grew out
 * of MCR-168's temporary demo driver; the auto-driver is gone, the seed stays.)
 */

/** ~8 s of settling at the fixed 60 Hz physics step: long enough to be up to
 *  speed and heeled on the beam reach before the first rendered frame.
 */
const PREROLL_STEPS = 8 * 60

export const createSeededSimulator = (
  onStep?: SimulatorOptions['onStep'],
  conditionsMode: ConditionsMode = 'steady',
): Simulator => {
  const sim = createSimulator({
    // Heading east (pi/2) against a wind from the north -> wind on the port
    // beam: a beam reach, the curriculum's fastest point of sail.
    initial: { heading: Math.PI / 2 },
    env: { windFromRad: 0, windSpeedMs: 9 }, // ~17 kn true from the north (a lively heel that still seats the rail in the water)
    controls: { rudder: 0, mainSheet: 0.5, jibSheet: 0.5 },
    conditionsMode,
    // The review-mistake classifier (MCR-176) taps this per-step seam. Absent in
    // tests / non-review callers; the ~8s beam-reach pre-roll feeds it harmless
    // non-mistake samples (no no-go, no luff), which just warms its dwell clock.
    onStep,
  })
  sim.stepN(PREROLL_STEPS)
  return sim
}
