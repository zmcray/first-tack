import { useState } from 'react'
import { frameProgress, type BoomSide, type Maneuver, scrubFrame, stepFrame } from './maneuvers'

/**
 * Steps through a tack or jibe frame by frame. The boat glyph rotates by the
 * frame's heading (wind is fixed coming from the top); the boom sits on the
 * frame's leeward side and you watch it cross as the bow passes through the
 * wind. Prev/next are bounded at the sequence ends (via stepFrame).
 */

const SIZE = 200
const C = SIZE / 2

const boomTip = (side: BoomSide): { x: number; y: number } => {
  // Local boat frame: bow up, aft down. Boom extends aft, swung to leeward.
  if (side === 'port') return { x: C - 30, y: C + 30 }
  if (side === 'starboard') return { x: C + 30, y: C + 30 }
  return { x: C, y: C + 42 } // centered (head to wind / dead downwind)
}

export function ManeuverStepper({
  maneuver,
  initialFrame = 0,
}: {
  maneuver: Maneuver
  initialFrame?: number
}) {
  // Clamp the initial index — it's the one entry point not already bounded by
  // the disabled prev/next buttons (a lesson could pass an out-of-range frame).
  // `initialFrame` seeds local state once (uncontrolled-from-prop): to reset or
  // re-seed, remount with a React `key`; a controlled mode is deferred to MCR-175.
  const [i, setI] = useState(() => stepFrame(initialFrame, 0, maneuver.frames.length))
  const frame = maneuver.frames[i]
  const progress = frameProgress(i, maneuver.frames.length)
  const tip = boomTip(frame.boomSide)
  const sailClass = frame.boomSide === 'center' ? 'stepper-sail is-luffing' : 'stepper-sail'

  return (
    <figure className="diagram">
      <svg className="stepper-svg" viewBox={`0 0 ${SIZE} ${SIZE}`} role="img" aria-label={`${maneuver.name}, step ${i + 1} of ${maneuver.frames.length}: ${frame.caption}`}>
        <ellipse className="stepper-water" cx={C} cy={C + 34} rx="74" ry="24" />
        <path className="stepper-arc" d="M 42 132 C 74 70, 126 70, 158 132" />
        <circle className="stepper-arc-dot" cx={42 + progress * 116} cy={132 - Math.sin(progress * Math.PI) * 62} r="3.2" />

        {/* Wind, fixed from the top. */}
        <line className="trim-wind-arrow" x1={C} y1={10} x2={C} y2={34} />
        <text className="diagram-wind-cue" x={C} y={8} textAnchor="middle" fontSize={9}>wind</text>

        {/* Boat rotated by the frame heading; the inner scale gives a low 3D deck perspective. */}
        <g transform={`rotate(${frame.headingDeg} ${C} ${C}) translate(${C} ${C}) scale(1 0.72) translate(${-C} ${-C})`}>
          <polygon className="stepper-hull-shadow" points={`${C},${C - 42} ${C - 19},${C + 42} ${C + 19},${C + 42}`} />
          <polygon className="stepper-hull" points={`${C},${C - 38} ${C - 15},${C + 34} ${C + 15},${C + 34}`} />
          <line className="stepper-mast" x1={C} y1={C + 10} x2={C} y2={C - 54} />
          <polygon className={sailClass} points={`${C},${C - 48} ${C},${C - 8} ${tip.x},${tip.y}`} />
          <line
            className="stepper-boom"
            x1={C}
            y1={C - 8}
            x2={tip.x}
            y2={tip.y}
          />
        </g>
      </svg>

      <div className="stepper-controls">
        <button
          className="stepper-btn"
          type="button"
          onClick={() => setI((n) => stepFrame(n, -1, maneuver.frames.length))}
          disabled={i === 0}
        >
          ‹ Prev
        </button>
        <span>
          {i + 1} / {maneuver.frames.length}
        </span>
        <button
          className="stepper-btn"
          type="button"
          onClick={() => setI((n) => stepFrame(n, +1, maneuver.frames.length))}
          disabled={i === maneuver.frames.length - 1}
        >
          Next ›
        </button>
      </div>
      <input
        className="stepper-scrubber"
        type="range"
        min="0"
        max={maneuver.frames.length - 1}
        step="1"
        value={i}
        aria-label={`Scrub ${maneuver.name} frames`}
        onChange={(e) => setI(scrubFrame(e.currentTarget.value, maneuver.frames.length))}
      />
      <p className="stepper-caption">{frame.caption}</p>
    </figure>
  )
}
