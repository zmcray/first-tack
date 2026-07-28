/**
 * Where Biscayne Bay is, in render-frame metres. The single map every layer
 * reads, so two pieces of the same coastline can never disagree about where the
 * coastline is.
 *
 * Bearings follow `frameAdapter`: north is three -Z, east is +X. Biscayne Bay
 * runs roughly north–south with the mainland (Miami, Brickell, Coconut Grove) to
 * the WEST and the barrier islands (Virginia Key, Key Biscayne) to the EAST, so
 * the mainland sits at negative X, the keys at positive X, and the boat sails
 * the open water between them.
 *
 * ---------------------------------------------------------------------------
 * The radii are COMPRESSED, and that is a considered choice, not a shortcut.
 *
 * From the Coconut Grove sailing grounds, Brickell is 5–6 km away and
 * Stiltsville nearly 10. The scene's haze is exponential-squared at
 * `RENDER_PARAMS.fog.density = 6.4e-4`, which leaves
 *
 *     1.8 km -> 27%   2.2 km -> 14%   2.6 km -> 6%   3.0 km -> 2.5%   3.5 km -> 0.9%
 *
 * of a surface's own radiance intact — and "intact" is generous, because the
 * horizon radiance it dissolves toward is tens of units of HDR while a shaded
 * concrete facade is hundredths of one. Past about 2.5 km a building does not
 * fade, it stops existing: whatever is left of it is rounding error against the
 * haze it is mixed with, and the whole city resolves to a flat card of horizon
 * sky. Geographically honest, and an empty frame.
 *
 * So the bay is pulled into the 1.6–2.9 km band. The near edge of that is set by
 * MIN_STANDOFF_M below (the water has to stay open); the far edge is downtown,
 * which is *meant* to be nearly gone — it is the pale layer Brickell is read
 * against. Even at the near edge the haze still takes two thirds of a surface,
 * which is what puts it firmly in the distance.
 *
 * The practical consequence, learned by shooting it: at these ranges a distant
 * surface CANNOT be made to read dark by darkening its albedo. Whatever albedo
 * it has arrives as hundredths of a unit against a horizon radiance of tens, so
 * the mix is the haze and nothing else. Everything legible out here is legible
 * for one of exactly two reasons — it interrupts the sky ABOVE the horizon band
 * (the towers, the pines, the lighthouse), or it is brighter than the haze (lit
 * windows, white paint, sand). Reach for one of those two, not for a darker hex.
 *
 * The BEARINGS and the ORDER along each shore are true. Only the radius is
 * squeezed, and it is squeezed uniformly, so the bay keeps its proportions.
 * ---------------------------------------------------------------------------
 */

/** West shore: the line the mainland's waterfront stands on. */
export const MAINLAND_SHORE_X = -1880
/** West shore: the tower lines stand a few hundred metres back from the water. */
export const DOWNTOWN_X = -2320
export const BRICKELL_X = -2060

/**
 * North-to-south stations along the west shore. Downtown is north of Brickell;
 * the Rickenbacker Causeway leaves the mainland between them; Coconut Grove's
 * low canopy runs south from the Brickell cluster. That sequence is the thing a
 * sailor actually recognises — get the order wrong and no amount of tower
 * detail rescues it.
 */
export const DOWNTOWN_Z: readonly [number, number] = [-2180, -1420]
export const BRICKELL_Z: readonly [number, number] = [-1340, -140]
export const GROVE_Z: readonly [number, number] = [220, 1820]
export const MAINLAND_SHORE_Z: readonly [number, number] = [-2350, 2150]

/** East shore: Virginia Key to the north-east, Key Biscayne south of it. */
export const VIRGINIA_KEY_X = 1720
export const VIRGINIA_KEY_Z: readonly [number, number] = [-1900, -830]
export const KEY_BISCAYNE_Z: readonly [number, number] = [-780, 1520]
/** The key narrows and bends west toward its southern tip at Cape Florida. */
export const KEY_BISCAYNE_X: readonly [number, number] = [1700, 1480]

/**
 * Cape Florida Lighthouse, at the southern tip of Key Biscayne. The single most
 * identifiable object in the bay and the only one placed by hand rather than
 * seeded, because "the lighthouse is roughly over there" is not a landmark.
 */
export const LIGHTHOUSE: readonly [number, number] = [1420, 1400]

/**
 * Stiltsville: the surviving wooden houses standing on pilings out on the flats
 * south-west of Cape Florida. Really about a kilometre offshore of the key on
 * the Biscayne Channel banks; kept nearer the boat than the key's own tip
 * because the identifying feature is the strip of open water UNDER each house,
 * and that gap is about a metre of subtended angle at this range.
 */
export const STILTSVILLE_ANCHOR: readonly [number, number] = [820, 1360]

/**
 * Rickenbacker Causeway: mainland to Virginia Key, closing the bay's northern
 * edge. Runs east–west, so a single Z with an X span.
 */
export const CAUSEWAY_Z = -1980
export const CAUSEWAY_X: readonly [number, number] = [-1900, 1760]
/** Where the high span (the William Powell bridge) arches over the channel. */
export const CAUSEWAY_ARCH_X = -520
export const CAUSEWAY_ARCH_HALF_SPAN = 420

/**
 * How far below the waterline every land skirt is carried.
 *
 * The layer this replaced put a shelving terrain surface THROUGH the water
 * plane, which produced two artefacts at once: a hard-edged polygon where the
 * shelf crossed y = 0, and terrain visible under the sea wherever something else
 * had already written depth there. A vertical wall stopped a metre and a half
 * under the surface has neither problem — the intersection is a straight line
 * along a straight edge, at two kilometres it is sub-pixel, and the opaque sea
 * covers everything below it. The near swell riding over the bottom of a distant
 * shore is then a real occlusion rather than a seam.
 */
export const SKIRT_M = -1.5

/**
 * Nothing in this module may come closer to the boat's operating area than this.
 *
 * Biscayne Bay is wide, shallow, open water; the whole feel of sailing it is
 * that the land is a rim around a large empty middle. Scenery that crept inside
 * a kilometre would also start to matter to the sim (which has no collision),
 * so this is a hard floor the tests assert rather than a guideline.
 */
export const MIN_STANDOFF_M = 1500
