import { clamp } from '../sim'

/**
 * Tack and jibe as ordered, authored frame sequences for the maneuver stepper.
 * The diagram rotates the boat glyph by `headingDeg` (0 = bow into the wind /
 * up, + = bow swung to starboard) and draws the boom on `boomSide` (leeward).
 * The teaching invariants: a tack passes through head-to-wind (~0 deg), a jibe
 * through dead-downwind (~180 deg), and the boom crosses sides exactly once.
 */

export type BoomSide = 'port' | 'starboard' | 'center'

export interface ManeuverFrame {
  readonly headingDeg: number
  readonly boomSide: BoomSide
  readonly caption: string
}

export interface Maneuver {
  readonly name: string
  readonly frames: readonly ManeuverFrame[]
}

export const TACK: Maneuver = {
  name: 'Tacking',
  frames: [
    { headingDeg: -45, boomSide: 'port', caption: 'Close-hauled on starboard tack — wind over the starboard side, boom eased to port.' },
    { headingDeg: -22, boomSide: 'port', caption: 'Head up toward the wind, turning into the eye.' },
    { headingDeg: 0, boomSide: 'center', caption: 'Head to wind — the sails luff as the bow passes through the eye.' },
    { headingDeg: 22, boomSide: 'starboard', caption: 'Through the wind: the sail crosses to the new side. Bear away.' },
    { headingDeg: 45, boomSide: 'starboard', caption: 'Close-hauled on port tack — the tack is complete.' },
  ],
}

export const JIBE: Maneuver = {
  name: 'Jibing',
  frames: [
    { headingDeg: 150, boomSide: 'starboard', caption: 'Broad reach on starboard tack — boom eased well out to starboard.' },
    { headingDeg: 165, boomSide: 'starboard', caption: 'Bear away toward dead downwind, gathering in the mainsheet.' },
    { headingDeg: 180, boomSide: 'center', caption: 'Dead downwind — the boom is centred, about to cross.' },
    { headingDeg: 200, boomSide: 'port', caption: 'The boom swings across — jibe! Duck and control the sheet.' },
    { headingDeg: 215, boomSide: 'port', caption: 'Broad reach on port tack — the jibe is complete.' },
  ],
}

export const MANEUVERS = { tack: TACK, jibe: JIBE } as const

/** Move to a new frame index, clamped to the sequence bounds. */
export const stepFrame = (index: number, dir: number, length: number): number =>
  clamp(index + dir, 0, length - 1)

/** Convert an `<input type="range">` value into a bounded maneuver frame. */
export const scrubFrame = (value: string, length: number): number => {
  const parsed = Number(value)
  if (!Number.isFinite(parsed)) return 0
  return clamp(Math.round(parsed), 0, length - 1)
}

/** Current frame as 0..1 progress through the maneuver. */
export const frameProgress = (index: number, length: number): number => {
  if (length <= 1) return 0
  return clamp(index, 0, length - 1) / (length - 1)
}
