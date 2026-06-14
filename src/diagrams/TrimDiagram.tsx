import { useId, useState } from 'react'
import { toRad } from '../sim'
import { boomAngleForTrim, boomSideForWind, sailState } from './trim'

/**
 * Live trim diagram: a top-down boat (bow up) with a sail the learner trims via
 * a slider. The sail draws (filled) or luffs (dashed, flagging) per the trim
 * teaching model (which reuses the sim's no-go angle). The wind angle is a prop
 * — the lesson picks the point of sail; the learner practises the trim. Boom
 * swings to leeward (the side away from the wind).
 */

const W = 240
const H = 200
const MAST = { x: W / 2, y: H / 2 - 34 }
const BOOM_LEN = 84

export function TrimDiagram({
  windAngleRad = toRad(90), // beam reach from starboard by default
  initialTrim = 0.5,
  readOnly = false,
}: {
  windAngleRad?: number
  initialTrim?: number
  readOnly?: boolean
}) {
  // `initialTrim` seeds local state once (uncontrolled-from-prop). A lesson that
  // resets the diagram should remount with a React `key`; a controlled mode is
  // deferred to the Lessons engine (MCR-175).
  const [trim, setTrim] = useState(initialTrim)
  const sliderId = useId()

  const state = sailState(windAngleRad, trim)
  const luffing = state === 'luffing'
  const boom = boomAngleForTrim(trim)
  // Leeward sign (port/starboard/centered) is the quarantined, tested sign math.
  const side = boomSideForWind(windAngleRad)
  // Boom extends aft (down, +y) from the mast, swung out toward leeward by `boom`.
  // In irons (side 0) there is no leeward side, so it flogs straight aft.
  const tip =
    side === 0
      ? { x: MAST.x, y: MAST.y + BOOM_LEN }
      : { x: MAST.x + side * BOOM_LEN * Math.sin(boom), y: MAST.y + BOOM_LEN * Math.cos(boom) }
  // A wind arrow coming FROM the wind direction toward the boat (top of the diagram).
  const windFrom = {
    x: W / 2 + 90 * Math.sin(windAngleRad),
    y: H / 2 - 90 * Math.cos(windAngleRad),
  }

  return (
    <figure className="diagram">
      <svg className="trim-svg" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`Trim diagram. The sail is ${state}.`}>
        {/* Wind arrow: from the wind's direction in toward the boat. */}
        <line className="trim-wind-arrow" x1={windFrom.x} y1={windFrom.y} x2={W / 2} y2={H / 2} />
        <circle className="diagram-wind-cue" cx={windFrom.x} cy={windFrom.y} r={3} />

        {/* Hull, bow up. */}
        <polygon
          className="trim-hull"
          points={`${W / 2},${H / 2 - 56} ${W / 2 - 18},${H / 2 + 44} ${W / 2 + 18},${H / 2 + 44}`}
        />

        {/* Sail/boom from the mast: a filled draught when attached, dashed flag when luffing. */}
        {luffing ? (
          <line className="trim-sail is-luffing" x1={MAST.x} y1={MAST.y} x2={tip.x} y2={tip.y} />
        ) : (
          <path
            className="trim-sail"
            d={`M ${MAST.x} ${MAST.y} Q ${(MAST.x + tip.x) / 2 + side * 16} ${(MAST.y + tip.y) / 2} ${tip.x} ${tip.y} Z`}
          />
        )}

        <text className="trim-state" x={W / 2} y={H - 8} textAnchor="middle">
          {luffing ? 'Luffing — trim in' : 'Drawing'}
        </text>
      </svg>
      <label className="stepper-caption" htmlFor={sliderId}>
        Trim: {Math.round(trim * 100)}% sheeted
      </label>
      <input
        id={sliderId}
        className="trim-range"
        type="range"
        min={0}
        max={1}
        step={0.01}
        value={trim}
        disabled={readOnly}
        onChange={(e) => setTrim(Number(e.target.value))}
      />
    </figure>
  )
}
