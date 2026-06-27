import { useMemo, useState } from 'react'
import { COURSE_ID, COURSE_VERSION } from '../lessons/content'
import { loadProgress } from '../lessons/progress'
import { DRILLS } from './content'
import { DrillRunner } from './DrillRunner'
import { deriveDrillUnlocks } from './unlocks'
import type { Drill } from './schema'
import './drills.css'

/**
 * The standalone drills surface: a catalog of the v1 drills that launches the
 * runner. Lazy-loaded by AppShell (like LessonView) so it code-splits out of the
 * free-sail path. `initialDrillId` opens a specific drill directly — the path a
 * lesson→drill launch arrives on.
 */
export default function DrillView({
  onExit,
  initialDrillId,
}: {
  onExit: () => void
  initialDrillId?: string
}) {
  const [progress] = useState(() => loadProgress(COURSE_ID, COURSE_VERSION))
  const unlocks = useMemo(() => deriveDrillUnlocks(DRILLS, progress), [progress])
  const [active, setActive] = useState<Drill | null>(
    () => {
      const drill = initialDrillId ? (DRILLS.find((d) => d.id === initialDrillId) ?? null) : null
      return drill && !deriveDrillUnlocks([drill], progress)[drill.id].locked ? drill : null
    },
  )

  if (active) return <DrillRunner drill={active} onExit={() => setActive(null)} />

  return (
    <div className="drill-catalog">
      <div className="drill-catalog-inner">
        <div className="drill-catalog-head">
          <h1 className="drill-catalog-title">Drills</h1>
          <button type="button" className="drill-back" onClick={onExit}>
            Free sail →
          </button>
        </div>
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
      </div>
    </div>
  )
}
