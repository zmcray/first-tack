import { Group, Mesh } from 'three'
import type { Texture, Vector3 } from 'three'
import { RENDER_PARAMS } from '../renderParams'
import { createHullFloat, sampleHullFloat, type SeaHeightAt } from '../boat/buoyancy'
import type { OceanHandles } from '../ocean'
import { createHullWash, type HullWash } from './hullWash'
import { createSpray, type SprayHandles } from './spray'
import { createWakeMaterial } from './wakeMaterial'
import { createWakeRibbon, type WakeRibbon } from './wakeRibbon'
import { createWakeTrail, type WakeTrail } from './wakeTrail'

/**
 * Everything the boat does to the water it is moving through.
 *
 * Four layers, split by what anchors them, because that split is what decides
 * whether the whole thing reads as real:
 *
 *   hullWash   BOAT-anchored. Bow wave, waterline froth, quarter wave. Forced
 *              waves, held in place by the hull making them.
 *   ribbon     WORLD-anchored. The Kelvin wake: free waves, laid down where the
 *              boat was and left there. Turn the boat and the wedge bends.
 *   spray      WORLD-anchored, ballistic. Gated on real impacts, not a timer.
 *   trail      the track history the ribbon is built from, pure maths.
 *
 * Everything reads the ocean's own wave uniforms by reference, so there is one
 * sea and not four: the wake cannot ride a stale wave table, and the hull wash
 * cannot sit on a surface the ocean is no longer drawing.
 *
 * Update ordering is deliberate and stated once. The trail is advanced FIRST so
 * the newest track sample is this frame's position — a ribbon rebuilt from
 * last frame's head visibly lags the transom by a boat length at speed.
 */

export interface WakeInputs {
  /**
   * The live ocean. Everything this layer needs is taken from it rather than
   * passed alongside it — the wave table (by reference), the foam tile and the
   * sun direction all come out of `ocean.material.uniforms`. A wake handed its
   * own copy of any of those is a wake that can silently end up on a different
   * sea, under a different sun, with a different foam grain from the water it
   * is drawn on, and each of those reads as a compositing error rather than as
   * a bug.
   */
  readonly ocean: OceanHandles
}

export interface WakeFrame {
  /** Boat position in the render frame (world XZ). */
  readonly x: number
  readonly z: number
  /** Boat yaw about +Y (render frame; `frameAdapter.headingToThreeYaw`). */
  readonly yawRad: number
  /** Surge (m/s, + forward) and sway (m/s, + to starboard) from the sim. */
  readonly surgeMs: number
  readonly swayMs: number
  /** Heel (rad, + = starboard rail down). */
  readonly heelRad: number
  /** True wind speed (m/s) and the direction it blows TOWARD (world XZ unit). */
  readonly windSpeedMs: number
  readonly downwindX: number
  readonly downwindZ: number
  /** Height of the sea surface above a world column. The SAME sampler the hull
   *  floats on, so the wash and the hull agree on where the water is. */
  readonly seaHeightAt: SeaHeightAt
}

export interface WakeHandles {
  /** Add this to the scene. Holds every wake object. */
  readonly group: Group
  /** Advance and re-pose the whole layer. Allocates nothing per frame. */
  update(dt: number, frame: WakeFrame): void
  /** Drop the track history — a teleport or a lesson reset, where a wake
   *  stretching across the world from the old position would be absurd. */
  reset(): void
  dispose(): void
}

/**
 * Where the transom sits relative to the boat's origin (m aft), and the
 * transom's own half-beam. The wake is laid from the transom, not from the
 * boat's centre: half a hull length of offset is very visible at close range,
 * and it is exactly the error that makes a wake look like it is being emitted
 * from inside the boat.
 */
const TRANSOM_AFT_M = 3.3
const TRANSOM_HALF_BEAM_M = 1.35

/** Where the stem meets the water, forward of the boat's origin (m). */
const STEM_FORWARD_M = 3.55

export const createWake = (inputs: WakeInputs): WakeHandles => {
  const w = RENDER_PARAMS.wake

  const trail: WakeTrail = createWakeTrail({
    trailSeconds: w.trailSeconds,
    sampleIntervalS: w.sampleIntervalS,
  })

  const ribbon: WakeRibbon = createWakeRibbon({
    lateralSegments: w.lateralSegments,
    maxHalfWidthM: w.maxHalfWidthM,
    minHalfWidthM: TRANSOM_HALF_BEAM_M,
    // Exactly the trail's capacity: a shorter strip would silently drop the
    // oldest samples the trail is still keeping, and the wake would end in a
    // hard edge partway astern instead of fading out.
    rows: trail.capacity,
  })

  const oceanUniforms = inputs.ocean.material.uniforms
  const waveUniforms = {
    uWaves: oceanUniforms.uWaves,
    uWaveTime: oceanUniforms.uWaveTime,
    uCellSlope: oceanUniforms.uCellSlope,
    uCellFloor: oceanUniforms.uCellFloor,
  }
  const foamMap = oceanUniforms.uFoamMap.value as Texture
  const sunDirection = oceanUniforms.uSunDirection.value as Vector3

  const ribbonMesh = new Mesh(
    ribbon.geometry,
    createWakeMaterial({
      waveUniforms,
      foamMap,
      sunDirection,
      minHalfWidthM: TRANSOM_HALF_BEAM_M,
    }),
  )
  ribbonMesh.name = 'wake-ribbon'
  ribbonMesh.frustumCulled = false
  ribbonMesh.renderOrder = 1

  const wash: HullWash = createHullWash({ waveUniforms, foamMap, sunDirection })

  const spray: SprayHandles = createSpray()

  const group = new Group()
  group.name = 'wake'
  group.add(ribbonMesh, wash.mesh, spray.points)

  const float = createHullFloat()

  return {
    group,
    update(dt, frame) {
      const cos = Math.cos(frame.yawRad)
      const sin = Math.sin(frame.yawRad)
      // Boat-local -> world, the same yaw convention buoyancy and the capture
      // presets use. Local -Z is forward, +X starboard.
      const fx = -sin
      const fz = -cos

      // Speed THROUGH THE WATER, both components. A boat crabbing sideways at
      // three knots of leeway is disturbing the water it is crabbing through,
      // and using surge alone under-reports that on every close reach.
      const speed = Math.hypot(frame.surgeMs, frame.swayMs)

      const transomX = frame.x - fx * TRANSOM_AFT_M
      const transomZ = frame.z - fz * TRANSOM_AFT_M
      // Advance the track BEFORE rebuilding, so the newest row is this frame's
      // transom rather than the previous frame's.
      trail.advance(dt, transomX, transomZ, fx, fz, speed)
      ribbon.rebuild(trail)

      // The hull's attitude on the sea, from the same four-point probe the
      // renderer poses the boat with — so the wash's waterline and the hull's
      // waterline are the same number rather than two estimates of it.
      sampleHullFloat(frame.seaHeightAt, frame.x, frame.z, frame.yawRad, float)
      wash.update(frame.x, frame.z, frame.yawRad, {
        speedMs: speed,
        heelRad: frame.heelRad,
        waterlineY: float.heave,
      })

      // Bow impact. The hull's stem sits at the fitted plane's forward end; the
      // sea at that point is sampled directly. The difference is how far the
      // water is standing OVER the bow, which is the burial a real impact is.
      const bowX = frame.x + fx * STEM_FORWARD_M
      const bowZ = frame.z + fz * STEM_FORWARD_M
      const hullBowY = float.heave + Math.sin(float.pitchRad) * STEM_FORWARD_M
      const seaAtBow = frame.seaHeightAt(bowX, bowZ)

      spray.update(dt, {
        bowX,
        bowY: hullBowY,
        bowZ,
        forwardX: fx,
        forwardZ: fz,
        speedMs: speed,
        bowSubmergenceM: seaAtBow - hullBowY,
        heelRad: frame.heelRad,
        windSpeedMs: frame.windSpeedMs,
        downwindX: frame.downwindX,
        downwindZ: frame.downwindZ,
      })
    },
    reset() {
      trail.clear()
      ribbon.rebuild(trail)
    },
    dispose() {
      ribbonMesh.removeFromParent()
      ribbon.dispose()
      ;(ribbonMesh.material as { dispose(): void }).dispose()
      wash.dispose()
      spray.dispose()
      group.removeFromParent()
    },
  }
}

/**
 * The wake's geometry, re-exported because it is genuinely reusable outside the
 * render layer: the Kelvin half-angle and the transverse wavelength are the two
 * numbers a lesson or a HUD would need to explain to a student why a wake looks
 * the way it does, and they are derived here rather than anywhere else.
 * Everything below that (the ribbon builder, the wash station lookup) stays
 * behind its own module and is imported directly by its tests.
 */
export { KELVIN_HALF_ANGLE_RAD, transverseWavelength } from './wakeTrail'
