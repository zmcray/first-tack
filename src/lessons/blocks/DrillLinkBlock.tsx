import type { DrillRef } from '../schema'

/**
 * Drill-launch CTA. Built drill refs enter the graded drill runtime; unbuilt
 * lesson refs still fall back to Free-Sail exposure.
 */
export function DrillLinkBlock({ drill, onLaunch }: { drill: DrillRef; onLaunch: () => void }) {
  return (
    <div className="lesson-drill">
      <button type="button" className="lesson-drill-cta" onClick={onLaunch}>
        {drill.label}
      </button>
      <p className="lesson-drill-note">Opens a practice run when available; otherwise opens free sail.</p>
    </div>
  )
}
