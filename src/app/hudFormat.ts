/**
 * Pure HUD presentation helpers. Kept out of Hud.tsx so the component file
 * exports only components (react-refresh) and the mapping is unit-testable.
 */

/** Max angle (degrees) the HUD tiller swings to either side at full helm. */
export const TILLER_MAX_DEG = 45

/**
 * Map a rudder value (−1 full port .. +1 full starboard) to the HUD tiller's
 * screen rotation in degrees. A tiller is pushed OPPOSITE the turn: +rudder is
 * starboard helm (the bow bears away to starboard), and the helmsman pushes the
 * tiller head to PORT to do it. In SVG screen space a positive rotate() is
 * clockwise (head swings right/starboard), so we negate — +rudder ⇒ negative
 * angle ⇒ head swings left/port. That visible opposite-motion is the lesson.
 */
export const tillerAngleDeg = (rudder: number): number => {
  // Clamp defensively; a non-finite rudder collapses to centered rather than
  // emitting `rotate(NaN)` (which the browser drops, freezing the indicator).
  const r = Number.isFinite(rudder) ? Math.max(-1, Math.min(1, rudder)) : 0
  const deg = -r * TILLER_MAX_DEG
  return deg === 0 ? 0 : deg // normalize -0 (from -0 * MAX) to +0
}
