import { AppShell } from './app/AppShell'

/**
 * First Tack. AppShell switches between the full-bleed Free-Sail simulator (the
 * default landing) and the lazily-loaded Lessons surface (M2). The sim stays the
 * first viewport; Lessons is entered by a discreet chart-ink affordance.
 */
export default function App() {
  return <AppShell />
}
