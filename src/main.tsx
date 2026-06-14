import { lazy, StrictMode, Suspense } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'

// Dev-only: `?gallery` renders the lesson-diagram gallery (MCR-173) in isolation
// for development + verification, until the Lessons engine embeds the components.
// Lazy-loaded so the gallery + its diagrams.css are code-split out of the default
// production bundle (MCR-205); the normal app render is unaffected.
// eslint-disable-next-line react-refresh/only-export-components -- entry module, not a fast-refresh boundary
const DiagramGallery = lazy(() => import('./diagrams/DiagramGallery'))
const showGallery = new URLSearchParams(window.location.search).has('gallery')

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    {showGallery ? (
      <Suspense fallback={null}>
        <DiagramGallery />
      </Suspense>
    ) : (
      <App />
    )}
  </StrictMode>,
)
