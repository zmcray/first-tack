import { Color } from 'three'

/**
 * Colour, and the one trick that makes distance work.
 *
 * The scene's fog dissolves a surface TOWARD the sky, which is exactly right for
 * how far away something reads. What it does not do is reduce contrast WITHIN a
 * layer: if two towers differ by 20% in value, they still differ by 20% of
 * whatever survives the haze, so a skyline four per cent intact still carries
 * four per cent of a full-contrast, fully-saturated city — and the eye reads
 * residual internal structure as sharpness no matter how faint the whole thing
 * is. That is precisely the "the most distant object in frame is the sharpest
 * thing in it" failure.
 *
 * So every layer's colours are collapsed toward their own mean BEFORE the shader
 * ever sees them, by an amount that rises with the layer's range. It is what a
 * matte painter does by hand, and it is the difference between a far skyline
 * that sits in the air and one that looks pasted on.
 */

/**
 * Grade a whole layer: collapse toward the layer's own mean, then desaturate
 * what is left. Two separate moves because they do different jobs — the first
 * kills the internal detail, the second kills the memory colour ("mangroves are
 * green") that survives it.
 */
const gradeLayer = (hexes: readonly number[], flatten: number, desaturate: number): Color[] => {
  const colors = hexes.map((hex) => new Color(hex))
  const mean = new Color(0, 0, 0)
  for (const c of colors) mean.add(c)
  mean.multiplyScalar(1 / colors.length)
  return colors.map((c) => {
    const graded = c.clone().lerp(mean, flatten)
    const luma = graded.r * 0.2126 + graded.g * 0.7152 + graded.b * 0.0722
    return graded.lerp(new Color(luma, luma, luma), desaturate)
  })
}

/**
 * How hard to flatten and desaturate at a given range. Fitted to the fog curve
 * rather than to taste: by 3 km the haze has taken 97% of the surface anyway, so
 * anything still carrying full internal contrast there is carrying it for no
 * reason.
 */
export const gradeForRange = (metres: number): { flatten: number; desaturate: number } => {
  const t = Math.min(1, Math.max(0, (metres - 1600) / 1600))
  return { flatten: 0.26 + 0.44 * t, desaturate: 0.06 + 0.42 * t }
}

/**
 * The one call every layer makes: base hues in, distance-graded colours out.
 *
 * `valueScale` is the second half of the layering. Haze alone already leaves a
 * near layer darker than a far one, but only by the few per cent that separates
 * their fog factors; nudging the near layers down as well is what turns three
 * ranges of city into three legibly stacked planes instead of one wall at three
 * slightly different opacities.
 */
export const rangeGraded = (hexes: readonly number[], metres: number, valueScale = 1): Color[] => {
  const { flatten, desaturate } = gradeForRange(metres)
  return gradeLayer(hexes, flatten, desaturate).map((c) => c.multiplyScalar(valueScale))
}

/**
 * Base hues, before grading. Authored as they would look at a hundred metres,
 * because that is the only way to author a colour you can reason about; the
 * grading above is what puts them two kilometres out.
 */
export const BAY_HUES = {
  /** Concrete and glass in shade — cool, because a backlit city always is. */
  towerMass: [0x2e3542, 0x252c38, 0x39404e, 0x2a313f, 0x333a48] as const,
  /** The continuous podium/low-rise band that fills the gaps between towers. */
  podium: 0x252c39,
  /** Curtain-wall glass. Dark and smooth so the sky, not the albedo, lights it. */
  glass: 0x141b25,
  /** Windows coming on. Linear HDR (see `cityLightsMaterial`), not an sRGB hex. */
  window: [96, 62, 27] as const,
  /** Coconut Grove's canopy: dense, dark, and much bluer than a paint-chip green. */
  groveCanopy: [0x1a2712, 0x131d10, 0x212f16] as const,
  /** Small Grove mid-rises poking through that canopy. */
  groveBuilding: [0x8e8778, 0x757066] as const,
  /** Mangrove and Australian pine on the keys — matted, down to the waterline. */
  mangrove: [0x25381b, 0x1c2c15, 0x2e4420, 0x223318] as const,
  /** The thin pale beach line under it. */
  beach: 0xf1e7c9,
  /** Cape Florida's tower: white-painted brick with a black lantern. */
  lighthouseTower: 0xe4dcc8,
  lighthouseLantern: 0x2b2f33,
  /** Stiltsville: weathered board, tin roofs, creosoted pilings. */
  stiltHouse: 0xeae4d6,
  stiltRoof: 0x6f6a5f,
  stiltPiling: 0x2e2822,
  /** Causeway deck and piers. */
  causeway: 0x3c4048,
} as const
