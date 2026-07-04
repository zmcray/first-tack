import { useRef, useState } from 'react'
import { NO_GO_HALF_ANGLE_RAD, pointOfSail, type PointOfSail } from '../sim'
import { bandSectors, type Point, polarToSvg, windReadingFromPointer } from './geometry'

/**
 * Points-of-sail wheel: the boat sits bow-up at the center; the learner drags
 * the wind marker around the rim and the wheel names the resulting point of sail
 * and shades the no-go zone. Classification comes from the sim (via geometry's
 * windReadingFromPointer), so it never disagrees with the simulator. The wind
 * marker is constrained to the rim — only its angle changes. Read-only mode
 * locks the drag for embedding in a non-interactive lesson step.
 */

const SIZE = 240
const CENTER: Point = { x: SIZE / 2, y: SIZE / 2 }
const RIM = 104
const SECTOR_OUTER = 96
const SECTOR_INNER = 26
/** Pointer-to-center distance (px²) below which the angle is ill-defined (atan2(0,0)). */
const CENTER_DEADZONE_SQ = 12 * 12

/** Muted maritime fills per point of sail (matches the M1 palette family). */
const BAND_FILL: Record<PointOfSail, string> = {
  'no-go': 'rgba(217, 79, 70, 0.32)', // warning red
  'close-hauled': 'rgba(127, 178, 217, 0.30)',
  'close-reach': 'rgba(127, 178, 217, 0.20)',
  'beam-reach': 'rgba(149, 196, 161, 0.26)',
  'broad-reach': 'rgba(201, 169, 110, 0.26)',
  run: 'rgba(234, 122, 134, 0.24)',
}

const BAND_LABEL: Record<PointOfSail, string> = {
  'no-go': 'No-go zone',
  'close-hauled': 'Close-hauled',
  'close-reach': 'Close reach',
  'beam-reach': 'Beam reach',
  'broad-reach': 'Broad reach',
  run: 'Running',
}

/** Annular wedge path between two angles (rad, +clockwise from up) and two radii. */
const wedgePath = (a0: number, a1: number, rInner: number, rOuter: number): string => {
  const o0 = polarToSvg(a0, rOuter, CENTER)
  const o1 = polarToSvg(a1, rOuter, CENTER)
  const i1 = polarToSvg(a1, rInner, CENTER)
  const i0 = polarToSvg(a0, rInner, CENTER)
  const large = a1 - a0 > Math.PI ? 1 : 0
  // sweep 1 = clockwise on the outer arc (angle increasing), 0 back on the inner.
  return `M ${o0.x} ${o0.y} A ${rOuter} ${rOuter} 0 ${large} 1 ${o1.x} ${o1.y} L ${i1.x} ${i1.y} A ${rInner} ${rInner} 0 ${large} 0 ${i0.x} ${i0.y} Z`
}

export function PointsOfSailWheel({
  initialWindRad = Math.PI / 2,
  readOnly = false,
}: {
  initialWindRad?: number
  readOnly?: boolean
}) {
  // `initialWindRad` seeds local state once (uncontrolled-from-prop). To reset or
  // drive the marker from a lesson step, remount with a React `key` rather than
  // mutating the prop — a controlled mode is deferred to the Lessons engine (MCR-175).
  const [windRad, setWindRad] = useState(initialWindRad)
  const svgRef = useRef<SVGSVGElement>(null)
  // Track the pointer id that owns the drag (not a boolean): with multi-touch a
  // second pointer must not move the marker or release the wrong capture.
  const activePointer = useRef<number | null>(null)

  const sectors = bandSectors()
  // windRad is already the exact wind angle; classify it straight through the
  // sim (single source of truth) rather than round-tripping via an SVG vector.
  const band = pointOfSail(windRad)
  const marker = polarToSvg(windRad, RIM, CENTER)

  const updateFromEvent = (e: { clientX: number; clientY: number }): void => {
    const svg = svgRef.current
    if (!svg) return
    const rect = svg.getBoundingClientRect()
    // Vector from the wheel center in client space; the wheel is square so the
    // angle is scale-independent. windReadingFromPointer maps it to an angle.
    const dx = e.clientX - (rect.left + rect.width / 2)
    const dy = e.clientY - (rect.top + rect.height / 2)
    // Near the hub the angle is ill-defined (atan2(0,0) snaps to dead-astern);
    // ignore updates inside a small deadzone so the marker doesn't jump.
    if (dx * dx + dy * dy < CENTER_DEADZONE_SQ) return
    setWindRad(windReadingFromPointer(dx, dy).angleRad)
  }

  const endDrag = (pointerId: number): void => {
    activePointer.current = null
    const svg = svgRef.current
    if (svg?.hasPointerCapture(pointerId)) svg.releasePointerCapture(pointerId)
  }

  const onPointerDown = (e: React.PointerEvent): void => {
    // primary button only; ignore a second pointer while one already owns the drag.
    if (readOnly || e.button !== 0 || activePointer.current !== null) return
    activePointer.current = e.pointerId
    svgRef.current?.setPointerCapture(e.pointerId)
    updateFromEvent(e)
  }
  const onPointerMove = (e: React.PointerEvent): void => {
    if (e.pointerId !== activePointer.current) return // only the owning pointer drives
    // readOnly can flip true under the finger (a lesson step locking the diagram
    // mid-drag); abandon the in-flight drag rather than keep updating.
    if (readOnly) {
      endDrag(e.pointerId)
      return
    }
    if (e.buttons === 0) {
      endDrag(e.pointerId) // missed the pointerup — recover rather than drag button-less
      return
    }
    updateFromEvent(e)
  }
  const onPointerUp = (e: React.PointerEvent): void => {
    if (e.pointerId !== activePointer.current) return
    endDrag(e.pointerId)
  }
  // Capture can drop without a pointerup (OS gesture, context menu); never get stuck.
  const onLostPointerCapture = (): void => {
    activePointer.current = null
  }

  return (
    <figure className="diagram">
      <svg
        ref={svgRef}
        className={`pos-wheel${readOnly ? '' : ' is-interactive'}`}
        viewBox={`0 0 ${SIZE} ${SIZE}`}
        role="img"
        aria-label={`Points of sail wheel. Wind is a ${BAND_LABEL[band]}.`}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        onLostPointerCapture={onLostPointerCapture}
      >
        {/* Thin diagonal hatch for the no-go wedge (restricted-water chart
            grammar). Duplicate ids across wheel instances are harmless: the
            pattern content is identical everywhere. */}
        <defs>
          <pattern id="nogo-hatch" patternUnits="userSpaceOnUse" width="6" height="6" patternTransform="rotate(45)">
            <rect width="6" height="6" className="pos-nogo-hatch-bg" />
            <line x1="0" y1="0" x2="0" y2="6" className="pos-nogo-hatch-line" />
          </pattern>
        </defs>

        {/* Band sectors, drawn on both the starboard (+) and port (-) halves. */}
        {sectors.flatMap((s) =>
          [1, -1].map((side) => {
            const a0 = side === 1 ? s.startRad : -s.endRad
            const a1 = side === 1 ? s.endRad : -s.startRad
            const active = s.band === band
            return (
              <path
                key={`${s.band}-${side}`}
                d={wedgePath(a0, a1, SECTOR_INNER, SECTOR_OUTER)}
                fill={BAND_FILL[s.band]}
                className={active ? 'pos-sector is-active' : 'pos-sector'}
              />
            )
          }),
        )}

        {/* No-go wedge emphasis at the top (+/- NO_GO_HALF_ANGLE_RAD). */}
        <path
          d={wedgePath(-NO_GO_HALF_ANGLE_RAD, NO_GO_HALF_ANGLE_RAD, SECTOR_INNER, SECTOR_OUTER)}
          className="pos-nogo"
        />

        {/* Boat glyph at center, bow up. */}
        <polygon points={`${CENTER.x},${CENTER.y - 18} ${CENTER.x - 8},${CENTER.y + 14} ${CENTER.x + 8},${CENTER.y + 14}`} className="pos-boat" />

        {/* Wind marker on the rim + a line to center. */}
        <line x1={CENTER.x} y1={CENTER.y} x2={marker.x} y2={marker.y} className="pos-wind-line" />
        <circle cx={marker.x} cy={marker.y} r={9} className="pos-wind-marker" />

        <text x={CENTER.x} y={SIZE - 10} className="pos-label" textAnchor="middle">
          {BAND_LABEL[band]}
        </text>
      </svg>
    </figure>
  )
}
