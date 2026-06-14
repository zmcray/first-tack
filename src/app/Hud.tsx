/**
 * The free-sail HUD ... the chrome from the freesail mockup, laid over the
 * full-bleed canvas. Presentational only: it renders a HudModel and nothing
 * more. SimCanvas polls the live sim (sim.readouts()) and feeds this, so every
 * number on screen is the real boat state, not decoration.
 *
 * The whole layer is pointer-events:none so camera drags pass straight through
 * to the canvas; only the Logbook control opts back in.
 */

import type { WindLayer } from '../render/windViz'
import { helmBar } from './hudFormat'
import { WIND_LAYERS } from './windToggles'

export interface HudModel {
  readonly speedKn: number
  readonly headingDeg: number
  readonly twsKn: number
  /** True wind angle, signed degrees from the bow (+ = from starboard). */
  readonly twaDeg: number
  /** Rudder position, -1 (full port helm) .. +1 (full starboard helm). */
  readonly rudder: number
  /** Mainsheet ease, 0 (sheeted hard) .. 100 (fully eased). */
  readonly mainEasePct: number
  /** Jib ease, 0 (sheeted hard) .. 100 (fully eased). */
  readonly jibEasePct: number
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
  onRelaunch,
}: {
  model: HudModel
  windLayers: Record<WindLayer, boolean>
  onToggleLayer: (layer: WindLayer) => void
  onRelaunch: () => void
}) {
  return (
    <div className="hud">
      <header className="hud-brand">
        <h1 className="hud-wordmark">First Tack</h1>
        <p className="hud-tagline">the sailing game that teaches you to sail</p>
        <p className="hud-mode">Free Sail</p>
      </header>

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
      </div>

      <div className="hud-wind">
        <svg className="hud-wind-arrow" viewBox="0 0 24 24" style={{ transform: `rotate(${model.twaDeg}deg)` }}>
          <path d="M12 3 V19 M12 19 L7.5 13.5 M12 19 L16.5 13.5" />
        </svg>
        <span className="hud-wind-label">true wind · {Math.round(model.twsKn)} kn</span>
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

      {/* Faint heading-tape ticks on the right edge (mockup detail). */}
      <svg className="hud-compass" viewBox="0 0 24 320" preserveAspectRatio="none" aria-hidden>
        {Array.from({ length: 21 }, (_, i) => {
          const y = i * 16
          const major = i % 5 === 0
          return <line key={i} x1={major ? 2 : 13} y1={y} x2={24} y2={y} className={major ? 'tick-major' : 'tick'} />
        })}
      </svg>

      {/* Control indicators: helm position (auto-centering) + sheet trim gauges.
          Display-only, so they inherit the layer's pointer-events:none. The fill
          shows how far each sheet is trimmed IN (eased = empty, hard = full). */}
      <div className="hud-controls" aria-hidden>
        <div className="hud-helm">
          <span className="hud-ctl-label">HELM</span>
          <div className="hud-helm-track">
            <span className="hud-helm-center" />
            <span
              className="hud-helm-fill"
              style={{ left: `${helmBar(model.rudder).leftPct}%`, width: `${helmBar(model.rudder).widthPct}%` }}
            />
          </div>
        </div>
        <div className="hud-gauge">
          <span className="hud-ctl-label">MAIN</span>
          <div className="hud-gauge-track">
            <span className="hud-gauge-fill" style={{ width: `${100 - model.mainEasePct}%` }} />
          </div>
        </div>
        <div className="hud-gauge">
          <span className="hud-ctl-label">JIB</span>
          <div className="hud-gauge-track">
            <span className="hud-gauge-fill" style={{ width: `${100 - model.jibEasePct}%` }} />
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
