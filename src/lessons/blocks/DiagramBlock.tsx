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
 * (normalizeDiagramRef); `resetKey` drives key-remount reset (the sanctioned
 * reset path — the components are uncontrolled-from-prop). Locking is via
 * `readOnly` on the wheel/trim only; ManeuverStepper has no readOnly.
 */
export function DiagramBlock({ diagram, resetKey, caption }: { diagram: DiagramRef; resetKey: string; caption?: ReactNode }) {
  const ref = normalizeDiagramRef(diagram)
  let figure: ReactNode
  switch (ref.type) {
    case 'points-of-sail':
      figure = <PointsOfSailWheel key={resetKey} initialWindRad={ref.initialWindRad} readOnly={ref.readOnly} />
      break
    case 'trim':
      figure = (
        <TrimDiagram key={resetKey} windAngleRad={ref.windAngleRad} initialTrim={ref.initialTrim} readOnly={ref.readOnly} />
      )
      break
    case 'maneuver':
      figure = <ManeuverStepper key={resetKey} maneuver={MANEUVERS[ref.maneuver]} initialFrame={ref.initialFrame} />
      break
  }
  return (
    <div className="lesson-diagram">
      {figure}
      {caption ? <figcaption className="lesson-diagram-caption">{caption}</figcaption> : null}
    </div>
  )
}
