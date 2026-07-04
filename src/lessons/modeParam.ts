/**
 * The top-level view, encoded in the URL for reload-survival. Lessons may also
 * carry a stable lesson id so a specific lesson can be refreshed or shared.
 * Mirrors the `?gallery` precedent in main.tsx. Pure + tested (no jsdom needed).
 */
export type View = 'free-sail' | 'lessons' | 'drills'

export type ViewSearchOptions = {
  lessonId?: string | null
}

/** Parse the view from a URL search string (e.g. `window.location.search`). */
export function parseView(search: string): View {
  const view = new URLSearchParams(search).get('view')
  if (view === 'lessons') return 'lessons'
  if (view === 'drills') return 'drills'
  return 'free-sail'
}

/** Parse a lesson id only when the URL is explicitly in the lessons view. */
export function parseLessonId(search: string): string | null {
  const params = new URLSearchParams(search)
  if (params.get('view') !== 'lessons') return null
  const lessonId = params.get('lesson')
  return lessonId && lessonId.trim() !== '' ? lessonId : null
}

/** Serialize a view to a search string. Free-sail is the bare default (no param). */
export function viewToSearch(view: View, options: ViewSearchOptions = {}): string {
  if (view === 'free-sail') return ''

  const params = new URLSearchParams({ view })
  if (view === 'lessons' && options.lessonId) params.set('lesson', options.lessonId)
  return `?${params.toString()}`
}
