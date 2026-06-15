import { lazy, Suspense, useEffect, useState } from 'react'
import { parseView, viewToSearch, type View } from '../lessons/modeParam'
import { SimCanvas } from './SimCanvas'

/**
 * Top-level view switch: Free-Sail (the default landing, per the PRD) or Lessons.
 * The Lessons surface is lazy-loaded so its bundle, diagrams.css, lessons.css,
 * and fonts code-split out of the Free-Sail/3D path (preserves MCR-205). View is
 * synced to `?view` for reload-survival (not deep-linking).
 */
export function AppShell() {
  const [view, setView] = useState<View>(() => parseView(window.location.search))

  useEffect(() => {
    const onPop = () => setView(parseView(window.location.search))
    window.addEventListener('popstate', onPop)
    return () => window.removeEventListener('popstate', onPop)
  }, [])

  const go = (next: View) => {
    setView(next)
    const search = viewToSearch(next)
    window.history.pushState(null, '', search === '' ? window.location.pathname : search)
  }

  if (view === 'lessons') {
    return (
      <Suspense fallback={null}>
        <LessonView onExit={() => go('free-sail')} />
      </Suspense>
    )
  }

  return (
    <>
      <SimCanvas />
      <button type="button" className="open-lessons" onClick={() => go('lessons')}>
        Lessons
      </button>
    </>
  )
}

const LessonView = lazy(() => import('../lessons/LessonView'))
