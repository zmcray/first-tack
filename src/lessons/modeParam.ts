/**
 * The top-level view, encoded in the URL for reload-survival (NOT full deep
 * linking — `?view` does not carry lesson/checkpoint state). Mirrors the
 * `?gallery` precedent in main.tsx. Pure + tested (no jsdom needed).
 */
export type View = 'free-sail' | 'lessons' | 'drills'

/** Parse the view from a URL search string (e.g. `window.location.search`). */
export function parseView(search: string): View {
  const view = new URLSearchParams(search).get('view')
  if (view === 'lessons') return 'lessons'
  if (view === 'drills') return 'drills'
  return 'free-sail'
}

/** Serialize a view to a search string. Free-sail is the bare default (no param). */
export function viewToSearch(view: View): string {
  return view === 'free-sail' ? '' : `?view=${view}`
}
