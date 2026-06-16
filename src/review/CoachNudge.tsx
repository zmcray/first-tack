import type { CoachingNudge } from './coach'
import './coach-nudge.css'

/**
 * The in-sim reflective coaching prompt (MCR-176) — "the sim observes, the tutor responds."
 * A non-modal lower-center card in the HUD layer, clear of the right-edge compass tape and
 * the lower control cluster / Relaunch button. Purely presentational: the surface owns
 * selection, throttling, and auto-dismiss (free-sail SimCanvas shows it always; drills behind
 * an opt-in toggle). Inherits the HUD layer's `pointer-events: none`, so it never intercepts
 * helm or sheet input.
 */
export function CoachNudge({ nudge }: { nudge: CoachingNudge | null }) {
  if (!nudge) return null
  return (
    <div className="coach-nudge" role="status" aria-live="polite">
      <p className="coach-nudge-text">{nudge.text}</p>
    </div>
  )
}
