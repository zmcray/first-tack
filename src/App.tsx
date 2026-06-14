import { SimCanvas } from './app/SimCanvas'

/**
 * First Tack ... the whole app is the full-bleed simulator for now. Lessons,
 * tutor, and HUD layers (M2+) compose around this canvas later. One composition,
 * no competing UI above the fold (DESIGN.md first-viewport rule).
 */
export default function App() {
  return <SimCanvas />
}
