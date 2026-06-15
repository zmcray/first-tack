import type { DrillRef } from '../schema'

/**
 * Drill-launch CTA. In v1 this enters Free-Sail as plain sim exposure (the
 * graded drill runtime + session handoff are MCR-172, keyed on `drill.subSkill`).
 */
export function DrillLinkBlock({ drill, onLaunch }: { drill: DrillRef; onLaunch: () => void }) {
  return (
    <div className="lesson-drill">
      <button type="button" className="lesson-drill-cta" onClick={onLaunch}>
        {drill.label}
      </button>
      <p className="lesson-drill-note">Opens the free-sail simulator. Graded drills arrive with the coach.</p>
    </div>
  )
}
