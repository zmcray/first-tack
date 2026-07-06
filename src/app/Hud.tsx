/**
 * The free-sail HUD ... the chrome from the freesail mockup, laid over the
 * full-bleed canvas. Presentational only: it renders a HudModel and nothing
 * more. SimCanvas polls the live sim (sim.readouts()) and feeds this, so every
 * number on screen is the real boat state, not decoration.
 *
 * The whole layer is pointer-events:none so camera drags pass straight through
 * to the canvas; controls opt back in where needed.
 */

import { useState } from 'react'
import type { WindLayer } from '../render/windViz'
import type { ConditionsMode } from '../sim'
import { tillerAngleDeg } from './hudFormat'
import type { PolarOverlayModel } from './polarOverlay'
import { POLAR_VIEWBOX } from './polarOverlay'
import { WIND_LAYERS } from './windToggles'

export interface HudModel {
  readonly speedKn: number
  readonly headingDeg: number
  readonly twsKn: number
  /** True wind angle, signed degrees from the bow (+ = from starboard). */
  readonly twaDeg: number
  /** Rudder position, -1 (full port helm) .. +1 (full starboard helm). */
  readonly rudder: number
  /** Live speed-vs-angle polar overlay, derived from simulator readouts only. */
  readonly polar: PolarOverlayModel
  /** Sheet ease, 0 (sheeted hard) .. 100 (fully eased). Main + jib move as one
   *  for now (SHEETS_LOCKED), so the HUD shows a single SAILS gauge. */
  readonly sailEasePct: number
  readonly conditionsMode: ConditionsMode
  readonly chopPct: number
}

/** Collapsed/open choice for the course card, remembered across sessions. */
const COURSE_CARD_KEY = 'first-tack:ui:course-card'

const loadCourseCardOpen = (): boolean => {
  try {
    return window.localStorage.getItem(COURSE_CARD_KEY) !== 'closed'
  } catch {
    return true
  }
}

const saveCourseCardOpen = (open: boolean): void => {
  try {
    window.localStorage.setItem(COURSE_CARD_KEY, open ? 'open' : 'closed')
  } catch {
    // Quota/private-mode failure just means the choice doesn't persist.
  }
}

/** Compass heading as a zero-padded 3-digit string, e.g. 42 -> "042". */
const heading3 = (deg: number): string =>
  Math.round(((deg % 360) + 360) % 360)
    .toString()
    .padStart(3, '0')

export function Hud({
  model,
  windLayers,
  onToggleLayer,
  onToggleConditions,
  onRelaunch,
  onOpenLessons,
  onOpenDrills,
}: {
  model: HudModel
  windLayers: Record<WindLayer, boolean>
  onToggleLayer: (layer: WindLayer) => void
  onToggleConditions: () => void
  onRelaunch: () => void
  onOpenLessons: () => void
  onOpenDrills: () => void
}) {
  const [courseCardOpen, setCourseCardOpen] = useState(loadCourseCardOpen)
  const toggleCourseCard = (open: boolean): void => {
    setCourseCardOpen(open)
    saveCourseCardOpen(open)
  }
  return (
    <div className="hud">
      <header className="hud-brand">
        <h1 className="hud-wordmark">First Tack</h1>
        <p className="hud-tagline">the sailing game that teaches you to sail</p>
        <p className="hud-mode">Free Sail</p>
      </header>

      <nav className="hud-nav" aria-label="Primary">
        <button type="button" className="hud-nav-button is-primary" onClick={onOpenLessons}>
          <span className="hud-nav-kicker">Course</span>
          <span className="hud-nav-label">Lessons</span>
        </button>
        <button type="button" className="hud-nav-button" onClick={onOpenDrills}>
          <span className="hud-nav-kicker">Practice</span>
          <span className="hud-nav-label">Drills</span>
        </button>
      </nav>

      {courseCardOpen ? (
        <aside className="hud-course-card" aria-label="Current course">
          <button
            type="button"
            className="hud-course-close"
            aria-label="Hide course card"
            onClick={() => toggleCourseCard(false)}
          >
            ×
          </button>
          <div className="hud-course-row">
            <span className="hud-course-index">01</span>
            <span className="hud-course-eyebrow">First Run</span>
          </div>
          <p className="hud-course-title">Find the wind. Hold the boat. Build the habit.</p>
          <div className="hud-course-actions">
            <button type="button" className="hud-course-action is-primary" onClick={onOpenLessons}>
              Lessons
            </button>
            <button type="button" className="hud-course-action" onClick={onOpenDrills}>
              Drills
            </button>
          </div>
        </aside>
      ) : (
        <button
          type="button"
          className="hud-course-pill"
          aria-label="Show course card"
          onClick={() => toggleCourseCard(true)}
        >
          01 · First Run
        </button>
      )}

      {/* Wind-cue toggles. The HUD layer is pointer-events:none; this panel opts
          back in (like the Logbook control) so the buttons are clickable. */}
      <div className="hud-wind-toggles" role="group" aria-label="Wind cues">
        {WIND_LAYERS.map(({ layer, label }) => (
          <button
            key={layer}
            type="button"
            className={`hud-toggle${windLayers[layer] ? ' is-on' : ''}`}
            aria-pressed={windLayers[layer]}
            onClick={() => onToggleLayer(layer)}
          >
            {label}
          </button>
        ))}
        <button
          type="button"
          className={`hud-toggle hud-toggle-conditions${model.conditionsMode === 'varied' ? ' is-on' : ''}`}
          aria-pressed={model.conditionsMode === 'varied'}
          onClick={onToggleConditions}
        >
          {model.conditionsMode === 'varied' ? `Varied · ${Math.round(model.chopPct)}% chop` : 'Steady conditions'}
        </button>
      </div>

      <div className="hud-wind">
        <svg className="hud-wind-arrow" viewBox="0 0 24 24" style={{ transform: `rotate(${model.twaDeg}deg)` }}>
          <path d="M12 3 V19 M12 19 L7.5 13.5 M12 19 L16.5 13.5" />
        </svg>
        <span className="hud-wind-label">
          true wind · <span className="hud-wind-speed">{Math.round(model.twsKn)}</span> kn
        </span>
      </div>

      <div className="hud-readouts">
        <div className="hud-stat">
          <span className="hud-stat-label">HDG</span>
          <span className="hud-stat-value">{heading3(model.headingDeg)}°</span>
        </div>
        <div className="hud-stat">
          <span className="hud-stat-value hud-speed">{model.speedKn.toFixed(1)}</span>
          <span className="hud-stat-unit">kn</span>
        </div>
      </div>

      <aside className="hud-polar" aria-label="Speed by wind angle polar">
        <div className="hud-polar-head">
          <span className="hud-polar-title">Polar</span>
          <span className="hud-polar-eff">{Math.round(model.polar.efficiencyPct)}%</span>
        </div>
        <svg className="hud-polar-svg" viewBox={`0 0 ${POLAR_VIEWBOX.size} ${POLAR_VIEWBOX.size}`} aria-hidden>
          <circle className="hud-polar-ring" cx={POLAR_VIEWBOX.center} cy={POLAR_VIEWBOX.center} r={POLAR_VIEWBOX.radius * 0.5} />
          <circle className="hud-polar-ring" cx={POLAR_VIEWBOX.center} cy={POLAR_VIEWBOX.center} r={POLAR_VIEWBOX.radius} />
          <path className="hud-polar-nogo" d={model.polar.noGoPathD} />
          <line className="hud-polar-axis" x1={POLAR_VIEWBOX.center} y1={10} x2={POLAR_VIEWBOX.center} y2={122} />
          <line className="hud-polar-axis" x1={10} y1={POLAR_VIEWBOX.center} x2={122} y2={POLAR_VIEWBOX.center} />
          <path className="hud-polar-target" d={model.polar.targetPathD} />
          <circle className="hud-polar-live" cx={model.polar.livePoint.x} cy={model.polar.livePoint.y} r="4.2" />
        </svg>
        <div className="hud-polar-meta">
          <span>{Math.round(model.polar.absTwaDeg)}° TWA</span>
          <span>{model.polar.speedKn.toFixed(1)} / {model.polar.targetSpeedKn.toFixed(1)} kn</span>
        </div>
      </aside>

      {/* Faint heading-tape ticks on the right edge (mockup detail). */}
      <svg className="hud-compass" viewBox="0 0 24 320" preserveAspectRatio="none" aria-hidden>
        {Array.from({ length: 21 }, (_, i) => {
          const y = i * 16
          const major = i % 5 === 0
          return <line key={i} x1={major ? 2 : 13} y1={y} x2={24} y2={y} className={major ? 'tick-major' : 'tick'} />
        })}
      </svg>

      {/* Control indicators: a tiller that swings opposite the turn (a tiller is
          pushed away from the direction you bear off toward) + sheet trim gauges.
          Display-only, so they inherit the layer's pointer-events:none. The gauge
          fill shows how far each sheet is trimmed IN (eased = empty, hard = full). */}
      <div className="hud-controls" aria-hidden>
        <div className="hud-tiller">
          <span className="hud-ctl-label">TILLER</span>
          <svg className="hud-tiller-svg" viewBox="-40 0 80 50">
            {/* Range arc the tiller head sweeps across. */}
            <path className="hud-tiller-arc" d="M -28 44 A 34 34 0 0 1 28 44" />
            {/* The arm pivots about the rudder head at the bottom (0,44). */}
            <g transform={`rotate(${tillerAngleDeg(model.rudder)} 0 44)`}>
              <line className="hud-tiller-arm" x1="0" y1="44" x2="0" y2="8" />
              <circle className="hud-tiller-grip" cx="0" cy="8" r="3.2" />
            </g>
            <circle className="hud-tiller-pivot" cx="0" cy="44" r="2.6" />
          </svg>
        </div>
        <div className="hud-gauge">
          <span className="hud-ctl-label">SAILS</span>
          <div className="hud-gauge-track">
            <span className="hud-gauge-fill" style={{ width: `${100 - model.sailEasePct}%` }} />
          </div>
        </div>
      </div>

      <button className="hud-logbook" type="button">
        Logbook
      </button>

      {/* Relaunch: re-seed the boat to the under-sail start (start over / recover
          from irons). Opts back into pointer events like Logbook; `R` also fires it. */}
      <button className="hud-relaunch" type="button" onClick={onRelaunch}>
        Relaunch
      </button>
    </div>
  )
}
