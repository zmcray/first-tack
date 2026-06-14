import { createSimulator, type Simulator } from '../sim'

/**
 * TEMPORARY demo driver for MCR-168. The free-sail loop (MCR-170 controls,
 * MCR-171 free sail) replaces this with real player input, and THIS WHOLE FILE
 * IS DELETED THEN ... it is deliberately self-contained so that removal is a
 * `git rm`, not surgery inside a component.
 *
 * Why it exists: the 3D scene needs something to render. The sim's default
 * initial state is head-to-wind and dead in the water (in irons) ... rendering
 * that would open the hero viewport on a stalled boat, contradicting DESIGN.md's
 * "the boat, already under sail" rule. So this puts the boat on a beam reach and
 * PRE-ROLLS the sim ~20 s to steady state before the first frame is ever drawn.
 *
 * Known limitation (acceptable for this issue, fixed by MCR-170): with no
 * steering the modeled weather helm slowly rounds the boat up toward the wind.
 * Over a long unattended session it will eventually head up and luff. Real
 * helm/auto-trim is the controls issue's job.
 */

/** ~8 s of settling at the fixed 60 Hz physics step: long enough to be up to
 *  speed and heeled on the beam reach, short enough that the unsteered weather
 *  helm has not yet rounded the boat up toward the wind (which bleeds off heel).
 */
const PREROLL_STEPS = 8 * 60

export const createDemoSimulator = (): Simulator => {
  const sim = createSimulator({
    // Heading east (pi/2) against a wind from the north -> wind on the port
    // beam: a beam reach, the curriculum's fastest point of sail.
    initial: { heading: Math.PI / 2 },
    env: { windFromRad: 0, windSpeedMs: 9 }, // ~17 kn true from the north (a lively heel that still seats the rail in the water)
    controls: { rudder: 0, mainSheet: 0.5, jibSheet: 0.5 },
  })
  sim.stepN(PREROLL_STEPS)
  return sim
}
