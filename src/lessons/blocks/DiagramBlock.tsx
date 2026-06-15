import type { ReactNode } from 'react'
import { ManeuverStepper } from '../../diagrams/ManeuverStepper'
import { PointsOfSailWheel } from '../../diagrams/PointsOfSailWheel'
import { TrimDiagram } from '../../diagrams/TrimDiagram'
import { MANEUVERS } from '../../diagrams/maneuvers'
import { normalizeDiagramRef } from '../validate'
import type { DiagramRef } from '../schema'
// The diagram components do not self-import their styles; the embedder must.
// Importing here keeps diagrams.css inside the lazy lesson chunk (MCR-205).
import '../../diagrams/diagrams.css'

/**
 * Renders a diagram from its typed descriptor. Numeric props are finite-guarded
 * (normalizeDiagramRef); locking is via `readOnly` on the wheel/trim only
 * (ManeuverStepper has no readOnly). Reset is PARENT-controlled: LessonPlayer
 * keys this block by `${lessonId}:${blockId}` — change that key (e.g. append an
 * attempt counter) to remount and re-seed the diagram. A key on the single inner
 * child would be inert, so the remount seam lives on the block element itself.
 */
export function DiagramBlock({ diagram, caption }: { diagram: DiagramRef; caption?: ReactNode }) {
  const ref = normalizeDiagramRef(diagram)
  let figure: ReactNode
  switch (ref.type) {
    case 'points-of-sail':
      figure = <PointsOfSailWheel initialWindRad={ref.initialWindRad} readOnly={ref.readOnly} />
      break
    case 'trim':
      figure = <TrimDiagram windAngleRad={ref.windAngleRad} initialTrim={ref.initialTrim} readOnly={ref.readOnly} />
      break
    case 'maneuver':
      figure = <ManeuverStepper maneuver={MANEUVERS[ref.maneuver]} initialFrame={ref.initialFrame} />
      break
  }
  return (
    <div className="lesson-diagram">
      {figure}
      {caption ? <figcaption className="lesson-diagram-caption">{caption}</figcaption> : null}
    </div>
  )
}
