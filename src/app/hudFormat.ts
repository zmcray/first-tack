/**
 * Pure HUD presentation helpers. Kept out of Hud.tsx so the component file
 * exports only components (react-refresh) and the mapping is unit-testable.
 */

/**
 * Map a rudder value (−1 full port .. +1 full starboard) to a centered fill bar:
 * a segment that grows from dead-center toward the helm side. Returns CSS
 * percentages (`leftPct` where the fill starts, `widthPct` how far it extends).
 * Center (0) is a zero-width fill at 50%; ±1 fills a full half toward that side.
 */
export const helmBar = (rudder: number): { leftPct: number; widthPct: number } => {
  // Clamp defensively; a non-finite rudder collapses to centered rather than
  // emitting `left:NaN%` (which the browser drops, hiding the indicator).
  const r = Number.isFinite(rudder) ? Math.max(-1, Math.min(1, rudder)) : 0
  const widthPct = Math.abs(r) * 50
  const leftPct = r >= 0 ? 50 : 50 - widthPct
  return { leftPct, widthPct }
}
