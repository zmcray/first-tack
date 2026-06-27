import { lazy, startTransition, Suspense, useEffect, useState } from 'react'
import { parseView, viewToSearch, type View } from '../lessons/modeParam'
import { resolveDrill } from '../drills/content'
import type { DrillRef } from '../lessons/schema'
import { SimCanvas } from './SimCanvas'
import { SurfaceErrorBoundary } from './SurfaceErrorBoundary'

/**
 * Top-level view switch: Free-Sail (the default landing, per the PRD), Lessons, or
 * Drills. The Lessons and Drills surfaces are lazy-loaded so their bundles and CSS
 * code-split out of the Free-Sail/3D path. View is synced to `?view` for
 * reload-survival (not deep-linking).
 */
export function AppShell() {
  const [view, setView] = useState<View>(() => parseView(window.location.search))
  // Which drill a lesson→drill launch targets (null = open the catalog).
  const [pendingDrillId, setPendingDrillId] = useState<string | null>(null)

  useEffect(() => {
    const onPop = () => {
      const next = parseView(window.location.search)
      if (next !== 'drills') setPendingDrillId(null) // don't reopen a stale drill on a later ?view=drills
      setView(next)
    }
    window.addEventListener('popstate', onPop)
    return () => window.removeEventListener('popstate', onPop)
  }, [])

  const go = (next: View) => {
    const search = viewToSearch(next)
    try {
      window.history.pushState(null, '', search === '' ? window.location.pathname : search)
    } catch {
      setView(parseView(window.location.search))
      return
    }
    startTransition(() => setView(next))
  }

  const openDrills = (drillId: string | null) => {
    setPendingDrillId(drillId)
    go('drills')
  }

  // Route a lesson's drill CTA by stable id first, then sub-skill; an unbuilt drill
  // falls back to free-sail (v1 lessons reference sub-skills with no built drill yet).
  const launchDrill = (ref: DrillRef) => {
    const drill = resolveDrill(ref)
    if (drill) openDrills(drill.id)
    else go('free-sail')
  }

  if (view === 'lessons') {
    return (
      <SurfaceErrorBoundary surface="Lessons" onExit={() => go('free-sail')}>
        <Suspense fallback={null}>
          <LessonView onExit={() => go('free-sail')} onLaunchDrill={launchDrill} />
        </Suspense>
      </SurfaceErrorBoundary>
    )
  }

  if (view === 'drills') {
    return (
      <SurfaceErrorBoundary surface="Drills" onExit={() => go('free-sail')}>
        <Suspense fallback={null}>
          <DrillView onExit={() => go('free-sail')} initialDrillId={pendingDrillId ?? undefined} />
        </Suspense>
      </SurfaceErrorBoundary>
    )
  }

  return <SimCanvas onOpenLessons={() => go('lessons')} onOpenDrills={() => openDrills(null)} />
}

const LessonView = lazy(() => import('../lessons/LessonView'))
const DrillView = lazy(() => import('../drills/DrillCatalog'))
