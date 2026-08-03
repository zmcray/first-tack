/**
 * The boat's track history, and the Kelvin geometry derived from it.
 *
 * Deliberately three-free and allocation-free after construction, for the same
 * reason `waveField.ts` is: this is the definition of WHERE the wake is, and it
 * has to be assertable in a unit test rather than only inspectable in a
 * screenshot.
 *
 * The one non-negotiable property is that a wake is laid down in WORLD space and
 * left behind. A wake parented to the hull swings with the boat when it turns,
 * which is an instant tell — the water astern does not know the boat has put the
 * helm over. So every sample here stores the world position AND the direction of
 * travel at the instant it was made, and the ribbon built from it fans out
 * perpendicular to THAT direction, not to where the bow is pointing now. Tack
 * the boat and the old track keeps its old heading; the wedge bends.
 *
 * Sampling is on a fixed time interval rather than a fixed distance. Both are
 * defensible, but time is what makes the Kelvin spread cheap and exact: every
 * sample's age is `index * interval`, so the envelope width is a closed form
 * instead of a running integral, and a boat that slows down gets a shorter wake
 * for free because its samples bunch up behind it.
 */

/**
 * Half-angle of the Kelvin wedge, radians.
 *
 * arcsin(1/3) = 19.47deg. This is a constant of deep-water gravity waves and
 * NOT an art dial: it falls out of the stationary-phase condition on a
 * dispersive wave system with c_group = c_phase / 2, and it is the same for a
 * duck and for a supertanker. Anything that widens or narrows it is drawing a
 * wake that could not physically exist, which the eye reads immediately even
 * when it cannot name what is wrong.
 */
export const KELVIN_HALF_ANGLE_RAD = Math.asin(1 / 3)

/** tan of the above, precomputed: the envelope's metres of spread per metre astern. */
export const KELVIN_SPREAD = Math.tan(KELVIN_HALF_ANGLE_RAD)

const GRAVITY = 9.81

/**
 * Wavelength (m) of the transverse waves standing inside the wedge.
 *
 * They are stationary in the boat's frame, which forces their phase speed to
 * equal the boat's speed; deep-water dispersion c = sqrt(g*lambda/(2*pi)) then
 * fixes the wavelength at 2*pi*V^2/g. At 3 m/s that is 5.8 m — several visible
 * arcs within a boat length or two astern, which is exactly what the eye uses to
 * judge speed. Getting this wrong (a fixed wavelength, say) makes every speed
 * look the same.
 */
export const transverseWavelength = (speedMs: number): number =>
  (2 * Math.PI * speedMs * speedMs) / GRAVITY

/** Floats stored per track sample. */
const SAMPLE_STRIDE = 6
const S_X = 0
const S_Z = 1
/** Unit forward (world XZ) at the instant of the sample. */
const S_FX = 2
const S_FZ = 3
/** Speed through the water (m/s) at the instant of the sample. */
const S_SPEED = 4
/**
 * Cumulative transverse-wave phase, in cycles, integrated along the track.
 *
 * Stored as an ABSOLUTE running total rather than a distance-behind-the-boat,
 * because the wavelength changes with speed: a per-sample `distance / lambda`
 * would jump every time the boat accelerated, and the quarter waves would visibly
 * slide along the track. Integrating d(distance)/lambda as the track is laid
 * makes the phase continuous by construction, and the ribbon reads it relative
 * to the newest sample.
 */
const S_PHASE = 5

/** One recorded instant of the boat's track, in world XZ. */
export interface TrackSample {
  readonly x: number
  readonly z: number
  /** Unit direction of travel at this instant (world XZ). */
  readonly fx: number
  readonly fz: number
  readonly speedMs: number
  /** Cycles of transverse-wave phase accumulated from the trail's start. */
  readonly phaseCycles: number
  /** Seconds since this sample was recorded, at the time it was read. */
  readonly ageS: number
}

export interface WakeTrailOptions {
  /** Seconds of track kept. Sets the capacity together with the interval. */
  readonly trailSeconds: number
  readonly sampleIntervalS: number
}

export interface WakeTrail {
  /** Samples currently held, 0..capacity. */
  readonly count: number
  readonly capacity: number
  /** Seconds between samples; every sample's age is a multiple of this. */
  readonly intervalS: number
  /**
   * Advance the trail by `dt` and record a sample when the interval elapses.
   *
   * Returns true if a sample was written. `fx/fz` need not be normalised — a
   * stationary boat has no direction of travel at all, and this is the one place
   * that can be resolved consistently (it reuses the previous heading rather
   * than emitting a zero vector that would collapse the ribbon).
   */
  advance(dt: number, x: number, z: number, fx: number, fz: number, speedMs: number): boolean
  /**
   * Read sample `i` counting from the OLDEST (i = 0) to the newest
   * (i = count - 1), into `out`. Oldest-first because that is the order the
   * ribbon's vertex rows run in, and it keeps the ring's wrap out of the
   * geometry builder entirely.
   */
  read(i: number, out: MutableTrackSample): TrackSample
  /** Drop the whole history (a teleport, a lesson reset). */
  clear(): void
}

/** The mutable form `read` fills. Callers keep one and reuse it. */
export interface MutableTrackSample {
  x: number
  z: number
  fx: number
  fz: number
  speedMs: number
  phaseCycles: number
  ageS: number
}

export const createTrackSample = (): MutableTrackSample => ({
  x: 0,
  z: 0,
  fx: 0,
  fz: -1,
  speedMs: 0,
  phaseCycles: 0,
  ageS: 0,
})

/**
 * Below this speed (m/s) a boat is drifting, not making way, and the direction
 * of "travel" is numerical noise. Hold the previous heading instead of letting
 * the ribbon's cross-sections spin.
 */
const MIN_TRACK_SPEED_MS = 0.05

export const createWakeTrail = (options: WakeTrailOptions): WakeTrail => {
  const intervalS = Math.max(1e-3, options.sampleIntervalS)
  const capacity = Math.max(2, Math.ceil(options.trailSeconds / intervalS))
  const data = new Float32Array(capacity * SAMPLE_STRIDE)

  /** Index one past the newest sample, modulo capacity. */
  let head = 0
  let count = 0
  /** Seconds since the newest sample was written. */
  let sinceSample = 0
  /** Running phase integral, in cycles. Carried across samples. */
  let phaseCycles = 0
  /** Last direction of travel that was trustworthy (see MIN_TRACK_SPEED_MS). */
  let lastFx = 0
  let lastFz = -1
  /** Where the previous sample was, for the phase integral's path length. */
  let lastX = 0
  let lastZ = 0

  const write = (x: number, z: number, fx: number, fz: number, speedMs: number): void => {
    const o = head * SAMPLE_STRIDE
    data[o + S_X] = x
    data[o + S_Z] = z
    data[o + S_FX] = fx
    data[o + S_FZ] = fz
    data[o + S_SPEED] = speedMs
    data[o + S_PHASE] = phaseCycles
    head = (head + 1) % capacity
    if (count < capacity) count++
  }

  return {
    get count() {
      return count
    },
    capacity,
    intervalS,
    advance(dt, x, z, fx, fz, speedMs) {
      const speed = Number.isFinite(speedMs) ? Math.abs(speedMs) : 0
      // A hull that is barely moving has no meaningful direction of travel, and
      // normalising a near-zero vector is how a wake ends up with one frame of
      // cross-sections pointing in a random direction.
      const len = Math.hypot(fx, fz)
      if (len > 1e-6 && speed > MIN_TRACK_SPEED_MS) {
        lastFx = fx / len
        lastFz = fz / len
      }

      if (count === 0) {
        lastX = x
        lastZ = z
        write(x, z, lastFx, lastFz, speed)
        sinceSample = 0
        return true
      }

      sinceSample += Math.max(0, dt)
      if (sinceSample < intervalS) return false
      sinceSample -= intervalS

      // Integrate phase over the path actually travelled since the last sample.
      // Guarded against a zero wavelength: at rest there are no transverse waves
      // to have a phase, so the integral simply does not advance.
      const step = Math.hypot(x - lastX, z - lastZ)
      const lambda = transverseWavelength(speed)
      if (lambda > 1e-3) phaseCycles += step / lambda
      lastX = x
      lastZ = z

      write(x, z, lastFx, lastFz, speed)
      return true
    },
    read(i, out) {
      // Oldest sample sits `count` slots back from the head.
      const slot = (head - count + i + capacity * 2) % capacity
      const o = slot * SAMPLE_STRIDE
      out.x = data[o + S_X]
      out.z = data[o + S_Z]
      out.fx = data[o + S_FX]
      out.fz = data[o + S_FZ]
      out.speedMs = data[o + S_SPEED]
      out.phaseCycles = data[o + S_PHASE]
      // The newest sample is `sinceSample` old, and each earlier one a further
      // interval on top. Continuous in time, so the ribbon does not step.
      out.ageS = sinceSample + (count - 1 - i) * intervalS
      return out
    },
    clear() {
      head = 0
      count = 0
      sinceSample = 0
      phaseCycles = 0
    },
  }
}

/**
 * Half-width (m) of the Kelvin envelope at a point of the track.
 *
 * The wedge is anchored to where the boat WAS: a disturbance made `ageS` ago at
 * speed V now sits `V * ageS` astern of the boat, and the envelope through it is
 * that distance times tan(19.47deg) either side of the track. So the ribbon's
 * spread is a direct read-out of how far the boat has travelled since — which is
 * exactly why a real wake lets you estimate a boat's speed from a still frame.
 *
 * `minHalfWidthM` is the transom's own half-beam. The mathematical envelope
 * closes to a point at the boat, but the disturbance does not: the water leaves
 * the hull at the width of the hull. Without the floor the first few metres of
 * wake taper to a needle and the trail visibly detaches from the boat.
 */
/**
 * How much wider than the Kelvin envelope the ribbon mesh is built.
 *
 * The strip has to extend PAST the cusp line, because the brightest thing on a
 * wake sits exactly at the cusp and a mask that is still non-zero where the mesh
 * stops gets cut off by the mesh's own rim — a dead-straight white line, which
 * is the one shape water never makes. The margin gives every term somewhere to
 * fade out into. Modest, because the extra area is fill rate spent on nothing.
 */
export const WAKE_ENVELOPE_MARGIN = 1.35

export const kelvinHalfWidth = (
  ageS: number,
  speedMs: number,
  maxHalfWidthM: number,
  minHalfWidthM = 0,
): number =>
  Math.min(
    maxHalfWidthM,
    Math.max(minHalfWidthM, speedMs * ageS * KELVIN_SPREAD),
  )
