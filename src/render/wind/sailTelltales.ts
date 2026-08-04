import type { Object3D } from 'three'
import { clamp, toRad, type SailForceResult } from '../../sim'
import { RENDER_PARAMS } from '../renderParams'
import {
  readTelltaleMetadata,
  type BoatRig,
  type TelltaleSail,
  type TelltaleSide,
} from '../boat/rigContract'
import type { WindCue } from '../windViz'
import { frameLerpFactor } from '../smoothing'

interface TelltaleEntry {
  readonly object: Object3D
  readonly sail: TelltaleSail
  readonly side: TelltaleSide
  readonly phase: number
  lift: number
}

/**
 * Diagnostic sail telltales driven by the authoritative per-sail flow state.
 * Under-trim disturbs the windward yarn; high-alpha separation disturbs the
 * leeward yarn; a deep luff eventually shakes both. The apparent-wind sign
 * chooses the physical windward face, so the lesson swaps correctly on a tack.
 * Each yarn keeps its own smoothed lift and phase — no binary all-sail snap.
 */
export const createSailTelltalesCue = (rig: BoatRig): WindCue => {
  const params = RENDER_PARAMS.windViz.telltale
  const maxLiftRad = toRad(params.luffLiftDeg)
  const tumbleRad = toRad(params.tumbleDeg)
  const flyingRippleRad = toRad(params.flyingRippleDeg)
  const responseAt60Hz = 1 - Math.exp(-params.responsePerSec / 60)
  const telltales: TelltaleEntry[] = []
  let elapsed = 0

  rig.root.traverse((object) => {
    const metadata = readTelltaleMetadata(object)
    if (metadata) telltales.push({ object, ...metadata, lift: 0 })
  })

  const severityFor = (
    result: SailForceResult,
    side: TelltaleSide,
    windward: TelltaleSide,
  ): number => {
    const deepLuff = clamp((result.luffSeverity - 0.62) / 0.38, 0, 1)
    const raw =
      side === windward
        ? Math.max(result.luffSeverity, deepLuff * 0.85)
        : Math.max(result.stallSeverity, deepLuff * 0.82)
    // Downwind the flow is separated but the sail is DRAWING, so the telltales
    // settle instead of tumbling. Without this the leeward tail flails forever
    // on any deep reach — the one point of sail where no trim can quiet it.
    return raw * (1 - result.dragPressure)
  }

  return {
    layer: 'telltales',
    setVisible(on) {
      for (const entry of telltales) entry.object.visible = on
    },
    update(dt, frame) {
      const safeDt = Number.isFinite(dt) ? clamp(dt, 0, 0.1) : 0
      elapsed += safeDt
      const response = frameLerpFactor(responseAt60Hz, safeDt)
      const windward: TelltaleSide = frame.apparent.angleRad >= 0 ? 'starboard' : 'port'

      for (const entry of telltales) {
        const result = entry.sail === 'main' ? frame.net.main : frame.net.jib
        const severity = severityFor(result, entry.side, windward)
        const tumble = 0.72 + 0.28 * Math.sin(elapsed * params.tumbleHz * Math.PI * 2 + entry.phase)
        const targetLift = severity * (maxLiftRad - tumbleRad + tumbleRad * tumble)
        entry.lift += (targetLift - entry.lift) * response

        const flyingRipple = (1 - severity) * flyingRippleRad * Math.sin(elapsed * 4.7 + entry.phase)
        entry.object.rotation.x = -(entry.lift + flyingRipple)
        entry.object.rotation.z = severity * toRad(7) * Math.sin(elapsed * 9.1 + entry.phase * 1.9)
      }
    },
    dispose() {
      telltales.length = 0
    },
  }
}
