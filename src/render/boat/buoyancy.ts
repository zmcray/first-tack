/**
 * Floats the hull on the actual wave field.
 *
 * Before this, the boat's vertical placement was `y = 0` plus a small synthetic
 * heave/pitch driven by a `chop` scalar. That was fine while the sea was a flat
 * mirror plane. Once the ocean gained real displacement it stopped being an
 * approximation and became a visible defect: the hull hung in mid-air over wave
 * troughs with its keel exposed, and crests washed through the deck. A boat that
 * does not move with the water it is on is the single loudest "this is a game"
 * signal a sailing scene can send.
 *
 * The approach is a four-point probe rather than a full hydrostatic solve. We
 * sample the surface at the bow, stern and both beam ends and read the plane
 * they imply:
 *
 *   heave = mean of the four            (how high the water is here)
 *   pitch = bow vs stern                (fore-and-aft trim)
 *   roll  = starboard vs port           (athwartships list)
 *
 * Four probes, not one, because a single centre sample gives heave but no
 * attitude, and a boat that heaves without pitching reads like a lift rather
 * than a hull. Four, not more, because the sampler inverts a Gerstner mapping by
 * fixed-point iteration and the cost is per-probe — and a hull is rigid, so
 * extra probes only average out detail the boat should be riding over anyway.
 *
 * Deliberately kinematic, not dynamic. This module is PRESENTATION: it reads the
 * sea and poses the boat. It adds no forces and no state, so it cannot disagree
 * with the sim about where the boat is or how fast it is going — the sim stays
 * the sole owner of the physics, exactly as `boatView`'s contract requires.
 * That also means no integration drift and no possibility of a feedback loop
 * between the render pose and the physics.
 */

/** Height of the sea surface above y=0 at a world (x, z). */
export type SeaHeightAt = (x: number, z: number) => number

export interface HullFloat {
  /** Vertical offset to add to the hull's rest waterline (m). */
  heave: number
  /** Bow-up positive (rad), about the boat's local +X. */
  pitchRad: number
  /** Starboard-up positive (rad), about the boat's local +Z. */
  rollRad: number
}

/**
 * Probe half-spacings (m) for a ~9 m sloop.
 *
 * Deliberately SHORTER than the real hull. Probing the true stem and transom
 * makes the boat track every short wave exactly, which looks like a plank
 * hinged in the middle rather than a hull with mass — a real boat bridges chop
 * shorter than its waterline and only responds to the swell underneath it. Two
 * thirds of the half-length is the usual compromise: it keeps the long-period
 * motion and quietly filters the rest.
 */
const PROBE_HALF_LENGTH_M = 3.0
const PROBE_HALF_BEAM_M = 1.25

/**
 * How much of the geometric wave slope actually reaches the hull's attitude.
 *
 * A rigid hull does not sit parallel to the instantaneous surface: buoyancy and
 * inertia damp it toward level, and the more so the shorter the wave. Passing
 * raw slope through makes the boat look magnetically stuck to the water. This
 * is the one honest fudge in the module and it is a look dial, not physics.
 */
const PITCH_RESPONSE = 0.55
const ROLL_RESPONSE = 0.45

/** Hard clamps (rad) so a steep crest can never throw the rig to a silly angle. */
const MAX_PITCH_RAD = 0.30
const MAX_ROLL_RAD = 0.26

const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v))

/**
 * Pose the hull on the sea under it.
 *
 * `yawRad` is the boat's heading in the RENDER frame, and the probe offsets are
 * boat-local with -Z forward (matching `capture.ts` and the rig hierarchy), so
 * the returned pitch and roll are already in the boat's own axes — which is the
 * frame `rig.heel` rotates in. Getting this wrong is the codebase's named bug
 * class, so the rotation is written once, here, and tested.
 *
 * `out` is caller-owned and mutated in place: this runs every frame.
 */
export const sampleHullFloat = (
  seaHeightAt: SeaHeightAt,
  x: number,
  z: number,
  yawRad: number,
  out: HullFloat,
): HullFloat => {
  const cos = Math.cos(yawRad)
  const sin = Math.sin(yawRad)

  // Boat-local (lx, lz) -> world, same yaw convention as capture.resolveLocalOffset.
  const probe = (lx: number, lz: number): number =>
    seaHeightAt(x + lx * cos + lz * sin, z + lz * cos - lx * sin)

  const bow = probe(0, -PROBE_HALF_LENGTH_M)
  const stern = probe(0, PROBE_HALF_LENGTH_M)
  const port = probe(-PROBE_HALF_BEAM_M, 0)
  const starboard = probe(PROBE_HALF_BEAM_M, 0)

  out.heave = (bow + stern + port + starboard) * 0.25

  // atan, not the small-angle shortcut: a steep crest against a 2.5 m probe base
  // is well outside the range where theta ~ sin(theta) still holds.
  const pitch = Math.atan2(bow - stern, PROBE_HALF_LENGTH_M * 2) * PITCH_RESPONSE
  const roll = Math.atan2(starboard - port, PROBE_HALF_BEAM_M * 2) * ROLL_RESPONSE

  out.pitchRad = clamp(pitch, -MAX_PITCH_RAD, MAX_PITCH_RAD)
  out.rollRad = clamp(roll, -MAX_ROLL_RAD, MAX_ROLL_RAD)
  return out
}

/** Allocate the scratch a caller reuses across frames. */
export const createHullFloat = (): HullFloat => ({ heave: 0, pitchRad: 0, rollRad: 0 })
