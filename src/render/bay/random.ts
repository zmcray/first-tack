/**
 * The one seeded PRNG the bay is built from.
 *
 * Determinism is load-bearing twice here. The capture harness compares two
 * renders of the same preset pixel for pixel, so a layout that reshuffled
 * between runs would make every A/B comparison worthless — and this scenery is
 * authored BY looking at those comparisons, which is only possible if the only
 * thing that changed between two shots is the thing I changed.
 */
export const mulberry32 = (seed: number): (() => number) => {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** Uniform sample in [lo, hi). */
export const between = (rand: () => number, lo: number, hi: number): number => lo + rand() * (hi - lo)

/**
 * Smooth, seeded 1-D value noise over a normalised parameter.
 *
 * Used for coastline crest height and canopy roughness, where what is wanted is
 * an irregular but CONTINUOUS edge. Per-vertex `rand()` gives a sawtooth that
 * reads as a serrated comb at two kilometres; interpolating between a handful
 * of octave samples gives a ragged treeline instead.
 */
export const wobble = (rand: () => number, octaves: number): ((t: number) => number) => {
  const waves = Array.from({ length: octaves }, (_, i) => ({
    frequency: Math.PI * 2 * (i + 1) * (1.7 + rand() * 0.6),
    phase: rand() * Math.PI * 2,
    amplitude: 1 / (i + 1),
  }))
  const norm = waves.reduce((sum, w) => sum + w.amplitude, 0)
  return (t: number) => waves.reduce((sum, w) => sum + w.amplitude * Math.sin(t * w.frequency + w.phase), 0) / norm
}
