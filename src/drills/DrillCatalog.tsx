import { useEffect, useState } from 'react'
import { DRILLS, resolveDrill } from './content'
import { DrillRunner } from './DrillRunner'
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
 * built drill yet).
 */
export default function DrillView({
  onExit,
  initialDrillRef,
}: {
  onExit: () => void
  initialDrillRef?: DrillRef
}) {
  // Resolve the launch ref ONCE, at mount; `active` then tracks catalog navigation.
  const [launched] = useState<Drill | null>(
    () => (initialDrillRef ? (resolveDrill(initialDrillRef) ?? null) : null),
  )
  const [active, setActive] = useState<Drill | null>(launched)

  // A launch ref that resolves to no built drill falls back to free-sail.
  const unresolvedLaunch = initialDrillRef != null && launched == null
  useEffect(() => {
    if (unresolvedLaunch) onExit()
    // eslint-disable-next-line react-hooks/exhaustive-deps -- mount-time launch routing only
  }, [])

  if (unresolvedLaunch) return null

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
          {DRILLS.map((drill) => (
            <li key={drill.id}>
              <button type="button" className="drill-catalog-item" onClick={() => setActive(drill)}>
                <div className="drill-catalog-item-title">{drill.title}</div>
                <div className="drill-catalog-item-objective">{drill.objective}</div>
              </button>
            </li>
          ))}
        </ul>
      </div>
    </div>
  )
}
