import { lazy, startTransition, Suspense, useEffect, useState } from 'react'
import { parseLessonId, parseView, viewToSearch, type View, type ViewSearchOptions } from '../lessons/modeParam'
import { tutorFromEnv } from '../lessons/claudeTutor'
import type { DrillRef } from '../lessons/schema'
import { SimCanvas } from './SimCanvas'
import { SurfaceErrorBoundary } from './SurfaceErrorBoundary'

/**
 * Top-level view switch: Free-Sail (the default landing, per the PRD), Lessons, or
 * Drills. The Lessons and Drills surfaces are lazy-loaded so their bundles and CSS
 * code-split out of the Free-Sail/3D path. View is synced to `?view`, and
 * lessons may carry `?lesson=<id>` for reload-safe deep links.
 */
export function AppShell() {
  const [view, setView] = useState<View>(() => parseView(window.location.search))
  const [tutor] = useState(() => tutorFromEnv())
  const [lessonRouteId, setLessonRouteId] = useState<string | null>(() => parseLessonId(window.location.search))
  // Which drill a lesson→drill launch targets (null = open the catalog).
  const [pendingDrillRef, setPendingDrillRef] = useState<DrillRef | null>(null)

  useEffect(() => {
    const onPop = () => {
      const next = parseView(window.location.search)
      if (next !== 'drills') setPendingDrillRef(null) // don't reopen a stale drill on a later ?view=drills
      setLessonRouteId(next === 'lessons' ? parseLessonId(window.location.search) : null)
      setView(next)
    }
    window.addEventListener('popstate', onPop)
    return () => window.removeEventListener('popstate', onPop)
  }, [])

  const go = (next: View, options: ViewSearchOptions = {}) => {
    const search = viewToSearch(next, options)
    try {
      window.history.pushState(null, '', search === '' ? window.location.pathname : search)
    } catch {
      setView(parseView(window.location.search))
      setLessonRouteId(parseLessonId(window.location.search))
      return
    }
    startTransition(() => {
      setLessonRouteId(next === 'lessons' ? (options.lessonId ?? null) : null)
      setView(next)
    })
  }

  const openDrills = (ref: DrillRef | null) => {
    setPendingDrillRef(ref)
    go('drills')
  }

  // Hand the raw DrillRef to the lazy drills chunk — resolving it there keeps
  // drill content (resolveDrill + definitions) out of the free-sail entry chunk;
  // DrillCatalog also applies the progress-based unlock gate (MCR-178) there.
  const launchDrill = (ref: DrillRef) => openDrills(ref)

  if (view === 'lessons') {
    return (
      <SurfaceErrorBoundary surface="Lessons" onExit={() => go('free-sail')}>
        <Suspense fallback={null}>
          <LessonView
            lessonId={lessonRouteId}
            onLessonChange={(lessonId) => go('lessons', { lessonId })}
            onExit={() => go('free-sail')}
            onLaunchDrill={launchDrill}
            tutor={tutor}
          />
        </Suspense>
      </SurfaceErrorBoundary>
    )
  }

  if (view === 'drills') {
    return (
      <SurfaceErrorBoundary surface="Drills" onExit={() => go('free-sail')}>
        <Suspense fallback={null}>
          <DrillView
            onExit={() => go('free-sail')}
            onOpenLessons={() => go('lessons')}
            initialDrillRef={pendingDrillRef ?? undefined}
          />
        </Suspense>
      </SurfaceErrorBoundary>
    )
  }

  return <SimCanvas onOpenLessons={() => go('lessons')} onOpenDrills={() => openDrills(null)} />
}

const LessonView = lazy(() => import('../lessons/LessonView'))
const DrillView = lazy(() => import('../drills/DrillCatalog'))
