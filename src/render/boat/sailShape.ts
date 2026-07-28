/**
 * The aerodynamic shape of a sail, as the renderer needs it.
 *
 * These are the numbers a sailor would actually name when looking at a sail:
 * how deep the belly is, where along the chord it sits, how much the head falls
 * off relative to the foot, and how hard the cloth is shaking. Keeping them as
 * plain data (no three types) means the sim->render binding in boatView can be
 * unit-tested without a GPU, and a future GLTF rig can satisfy the same contract.
 */
export interface SailShape {
  /**
   * Signed leeward fill, -1 (bellied to port) .. +1 (starboard). The sign picks
   * which side the draft bulges to; the magnitude scales how powered-up the
   * cloth looks. 0 is a dead-flat sail.
   */
  readonly fill: number
  /**
   * Twist: how far the head's chord is rotated to leeward of the foot's, in
   * radians, always positive. This is the single strongest "is that a real
   * sail" cue — a sail whose sections are all parallel reads as folded card.
   * The renderer applies it in the direction `fill` points.
   */
  readonly twistRad: number
  /**
   * Chord fraction (0 at the luff, 1 at the leech) where the belly is deepest.
   * Real draft sits around 40-50% and creeps aft as the cloth loads up; luff
   * tension drags it forward again.
   */
  readonly draftPos: number
  /** 0..1 how violently the cloth is flogging (a luffing or stalled sail). */
  readonly flutter: number
  /** Sim seconds. Drives every oscillation, so motion pauses when the sim does. */
  readonly time: number
}

export const FLAT_SAIL: SailShape = {
  fill: 0,
  twistRad: 0,
  draftPos: 0.45,
  flutter: 0,
  time: 0,
}

/**
 * A live sail the renderer can reshape each frame. `shape` mirrors the last
 * value applied so the binding is observable in tests without reading GPU state.
 */
export interface SailHandle {
  readonly shape: SailShape
  setShape(shape: SailShape): void
}
