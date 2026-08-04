import { useEffect, useMemo, useState } from 'react'
import { COURSE_ID, COURSE_VERSION } from '../lessons/courseMeta'
import { loadProgress } from '../lessons/progress'
import { DRILLS, resolveDrill } from './content'
import { DrillRunner } from './DrillRunner'
import { deriveDrillUnlocks } from './unlocks'
import type { DrillRef } from '../lessons/schema'
import type { Drill } from './schema'
import './drills.css'

/**
 * The standalone drills surface: a catalog of the v1 drills that launches the
 * runner. Lazy-loaded by AppShell (like LessonView) so it code-splits out of the
 * free-sail path. `initialDrillRef` opens a specific drill directly — the path a
 * lesson→drill launch arrives on. The ref is resolved HERE (id first, then
 * sub-skill) so drill definitions stay inside this lazy chunk; an unbuilt drill
 * falls back to free-sail via `onExit` (v1 lessons reference sub-skills with no
 * built drill yet). A drill still locked by lesson progress (MCR-178) opens the
 * catalog instead, where the lock state is visible.
 */
export default function DrillView({
  onExit,
  onOpenLessons,
  initialDrillRef,
}: {
  onExit: () => void
  onOpenLessons: () => void
  initialDrillRef?: DrillRef
}) {
  const [progress] = useState(() => loadProgress(COURSE_ID, COURSE_VERSION))
  const unlocks = useMemo(() => deriveDrillUnlocks(DRILLS, progress), [progress])
  // Resolve the launch ref ONCE, at mount; `active` then tracks catalog navigation.
  const [launched] = useState<Drill | null>(
    () => (initialDrillRef ? (resolveDrill(initialDrillRef) ?? null) : null),
  )
  const [active, setActive] = useState<Drill | null>(
    launched && !unlocks[launched.id]?.locked ? launched : null,
  )

  // A launch ref that resolves to no built drill falls back to free-sail.
  const unresolvedLaunch = initialDrillRef != null && launched == null
  useEffect(() => {
    if (unresolvedLaunch) onExit()
    // eslint-disable-next-line react-hooks/exhaustive-deps -- mount-time launch routing only
  }, [])

  if (unresolvedLaunch) return null

  if (active) return <DrillRunner drill={active} onExit={() => setActive(null)} />

  const allLocked = DRILLS.every((drill) => unlocks[drill.id]?.locked)

  return (
    <div className="drill-catalog">
      <div className="drill-catalog-inner">
        <header className="drill-catalog-head">
          <div>
            <h1 className="drill-catalog-title">Drills</h1>
            <p className="drill-catalog-tagline">Practice one skill until it is yours</p>
          </div>
          {/* Two ways out, always visible: the course that unlocks these, and the
              water. A locked catalog with no exit is a dead end. */}
          <nav className="drill-catalog-nav">
            <button type="button" className="drill-catalog-exit" onClick={onOpenLessons}>
              Lessons
            </button>
            <button type="button" className="drill-catalog-exit" onClick={onExit}>
              Free sail →
            </button>
          </nav>
        </header>
        <ul className="drill-catalog-list">
          {DRILLS.map((drill) => {
            const unlock = unlocks[drill.id]
            return (
            <li key={drill.id}>
              <button
                type="button"
                className={`drill-catalog-item${unlock.locked ? ' is-locked' : ''}`}
                onClick={() => {
                  if (!unlock.locked) setActive(drill)
                }}
                disabled={unlock.locked}
              >
                <div className="drill-catalog-item-title">{drill.title}</div>
                <div className="drill-catalog-item-objective">{drill.objective}</div>
                {unlock.locked ? <div className="drill-catalog-lock">Complete Points of Sail to unlock</div> : null}
              </button>
            </li>
            )
          })}
        </ul>
        {allLocked ? (
          <div className="drill-catalog-empty">
            <p className="drill-catalog-empty-note">
              Every drill here is timed and graded, so each one waits on the lesson that teaches it.
              Points of Sail opens all three.
            </p>
            <button type="button" className="drill-catalog-cta" onClick={onOpenLessons}>
              Start Points of Sail
            </button>
          </div>
        ) : null}
      </div>
    </div>
  )
}
