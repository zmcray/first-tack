import './diagrams.css'
import { ManeuverStepper } from './ManeuverStepper'
import { JIBE, TACK } from './maneuvers'
import { PointsOfSailWheel } from './PointsOfSailWheel'
import { TrimDiagram } from './TrimDiagram'

/**
 * Dev harness that renders the lesson diagrams in isolation so they can be
 * built + browser-verified before the Lessons engine (MCR-175) embeds them.
 * Mounted behind the `?gallery` flag in main.tsx — not a product surface.
 */
// Default export so main.tsx can lazy-import it, code-splitting the dev gallery
// (and its diagrams.css) out of the production bundle (MCR-205).
export default function DiagramGallery() {
  return (
    <div className="diagrams diagram-gallery">
      <section>
        <h2>Points of sail</h2>
        <PointsOfSailWheel />
      </section>
      <section>
        <h2>Sail trim</h2>
        <TrimDiagram />
      </section>
      <section>
        <h2>Tack</h2>
        <ManeuverStepper maneuver={TACK} />
      </section>
      <section>
        <h2>Jibe</h2>
        <ManeuverStepper maneuver={JIBE} />
      </section>
    </div>
  )
}
