import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'
import { DiagramGallery } from './diagrams/DiagramGallery'

// Dev-only: `?gallery` renders the lesson-diagram gallery (MCR-173) in isolation
// for development + verification, until the Lessons engine embeds the components.
// The default render is unchanged.
const showGallery = new URLSearchParams(window.location.search).has('gallery')

createRoot(document.getElementById('root')!).render(
  <StrictMode>{showGallery ? <DiagramGallery /> : <App />}</StrictMode>,
)
