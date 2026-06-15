/**
 * The top-level view, encoded in the URL for reload-survival (NOT full deep
 * linking — `?view` does not carry lesson/checkpoint state). Mirrors the
 * `?gallery` precedent in main.tsx. Pure + tested (no jsdom needed).
 */
export type View = 'free-sail' | 'lessons'

/** Parse the view from a URL search string (e.g. `window.location.search`). */
export function parseView(search: string): View {
  return new URLSearchParams(search).get('view') === 'lessons' ? 'lessons' : 'free-sail'
}

/** Serialize a view to a search string. Free-sail is the bare default (no param). */
export function viewToSearch(view: View): string {
  return view === 'lessons' ? '?view=lessons' : ''
}
