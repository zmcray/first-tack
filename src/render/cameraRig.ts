import { PerspectiveCamera, Vector3 } from 'three'
import { RENDER_PARAMS } from './renderParams'
import { frameLerpFactor } from './smoothing'

/**
 * Damped chase camera with a manual-orbit override that eases back to chase
 * after the player stops dragging. The hard-won project lesson (MCR-167) is
 * that frame-convention sign errors are this codebase's named bug class, so all
 * target geometry lives in PURE functions that are unit-tested in isolation;
 * the {@link CameraRig} controller only holds state and lerps between poses.
 *
 * World frame (matches frameAdapter.ts): right-handed, Y up. A boat at heading
 * 0 faces three -Z (north); stern is +Z, starboard +X. The chase offset is
 * therefore (0, +up, +back): behind the stern and above. `yaw` is the three yaw
 * (rotation about +Y), already converted by headingToThreeYaw (yaw =
 * -compassHeading), so rotating the offset about +Y by `yaw` keeps the camera
 * astern of any heading rather than ahead of it.
 *
 * State machine:
 *
 *   ┌─────────┐  beginOrbit / drag   ┌──────────────────┐
 *   │  CHASE  │ ───────────────────▶ │ ORBIT (dragging) │
 *   │ (lerp   │                      │ orbit the boat    │
 *   │  to     │ ◀──────────────────  │ track its motion  │
 *   │  pose)  │   idle > 4s ease-back └──────────────────┘
 *   └─────────┘        ▲                       │ endOrbit
 *        ▲             │                       ▼
 *        │      ┌──────────────┐  still idle  ┌──────────────────┐
 *        └───── │  EASE-BACK   │ ◀─────────── │ ORBIT (released,  │
 *  reached pose │ lerp→chase   │   < 4s idle  │  holding pose)    │
 *               └──────────────┘ ───────────▶ └──────────────────┘
 *                                   drag again
 *
 * CHASE ⇄ ORBIT(dragging) → (idle > 4s) → ease-back → CHASE.
 */

/**
 * Ideal chase pose for a boat at `boatPos` facing three-yaw `yaw`. The local
 * offset (0, chaseUpM, chaseBackM) is rotated about +Y by `yaw` and added to
 * the boat: at yaw 0 the camera sits at boatPos + (0, +5.5, +13), behind and
 * above. lookAt is a point lookUpM above the boat (deck height-ish).
 */
/** Module-shared up axis; never mutated, so one allocation for the lifetime. */
const UP = new Vector3(0, 1, 0)

export const chaseCameraTarget = (
  boatPos: Vector3,
  yaw: number,
  params: typeof RENDER_PARAMS.camera = RENDER_PARAMS.camera,
  outPos: Vector3 = new Vector3(),
  outLook: Vector3 = new Vector3(),
): { position: Vector3; lookAt: Vector3 } => {
  // Stern-quarter offset (side, up, back) rotated by the boat's yaw so it stays
  // astern-and-to-one-side, then added to the boat. Writes into the out vectors
  // (the controller passes reused scratch each frame; callers/tests that omit
  // them get fresh vectors).
  outPos
    .set(params.chaseSideM, params.chaseUpM, params.chaseBackM)
    .applyAxisAngle(UP, yaw)
    .add(boatPos)
  outLook.set(boatPos.x, boatPos.y + params.lookUpM, boatPos.z)
  return { position: outPos, lookAt: outLook }
}

/** Clamp a camera distance into the zoom range. */
export const clampDistance = (
  distance: number,
  min: number = RENDER_PARAMS.camera.minDistanceM,
  max: number = RENDER_PARAMS.camera.maxDistanceM,
): number => Math.min(max, Math.max(min, distance))

/** Smallest gap kept between the orbit elevation and the poles (radians). */
const ELEVATION_POLE_MARGIN = 0.05

/** Highest elevation the orbit may reach before the +Y pole (radians). */
const MAX_ELEVATION = Math.PI / 2 - ELEVATION_POLE_MARGIN

/**
 * Spherical → cartesian for manual orbit around `target`. Guards against
 * degeneracy: `distance` is clamped to >= minDistanceM (so the camera can never
 * collapse onto the target or go negative) and `elevation` is clamped to within
 * ±(π/2 − margin) so the horizontal radius never vanishes and no component goes
 * NaN. `azimuth` measures around +Y from +Z; elevation lifts toward +Y.
 */
export const orbitToPosition = (
  target: Vector3,
  azimuth: number,
  elevation: number,
  distance: number,
  out: Vector3 = new Vector3(),
): Vector3 => {
  const safeDistance = Math.max(
    RENDER_PARAMS.camera.minDistanceM,
    Number.isFinite(distance) ? distance : RENDER_PARAMS.camera.minDistanceM,
  )
  const safeElevation = Math.min(
    MAX_ELEVATION,
    Math.max(-MAX_ELEVATION, Number.isFinite(elevation) ? elevation : 0),
  )
  const safeAzimuth = Number.isFinite(azimuth) ? azimuth : 0
  const horizontal = Math.cos(safeElevation) * safeDistance
  return out.set(
    target.x + horizontal * Math.sin(safeAzimuth),
    target.y + safeDistance * Math.sin(safeElevation),
    target.z + horizontal * Math.cos(safeAzimuth),
  )
}

/** Construct the scene's perspective camera from the tuned params. */
export const createPerspectiveCamera = (aspect: number): PerspectiveCamera => {
  const { fov, near, far } = RENDER_PARAMS.camera
  return new PerspectiveCamera(fov, aspect, near, far)
}

/**
 * Stateful chase/orbit controller. The render loop calls {@link update} each
 * frame and reads {@link current} to drive a PerspectiveCamera. Input handlers
 * call beginOrbit/updateOrbit/endOrbit and zoom. The controller owns its own
 * elapsed-ms clock (advanced by dt) so it does not depend on wall-clock time.
 */
export class CameraRig {
  /** Live camera pose the render loop applies (position + lookAt). */
  current: { position: Vector3; lookAt: Vector3 }

  private params: typeof RENDER_PARAMS.camera
  /** Monotonic ms clock advanced by update(dt). */
  private elapsedMs: number
  /** elapsedMs of the most recent orbit input (drag/zoom), or -Infinity. */
  private lastOrbitMs: number
  /** True between beginOrbit() and endOrbit(). */
  private dragging: boolean
  /** An orbit pose has been used and still needs to ease back to chase. */
  private returningToChase: boolean
  /** Remaining return error, independent of a moving chase target. */
  private returnError: number
  /** Orbit spherical state around the boat. */
  private azimuth: number
  private elevation: number
  private distance: number
  /** Reused each frame so update() allocates no vectors in the hot path. */
  private readonly chasePos = new Vector3()
  private readonly chaseLook = new Vector3()
  private readonly orbitPos = new Vector3()

  constructor(initialBoatPos: Vector3, initialYaw: number) {
    this.params = RENDER_PARAMS.camera
    this.elapsedMs = 0
    this.lastOrbitMs = Number.NEGATIVE_INFINITY
    this.dragging = false
    this.returningToChase = false
    this.returnError = 0

    const chase = chaseCameraTarget(initialBoatPos, initialYaw, this.params)
    this.current = {
      position: chase.position.clone(),
      lookAt: chase.lookAt.clone(),
    }

    // Seed the orbit spherical state from the chase offset so the first drag
    // starts exactly where the chase camera already sits (no jump).
    const offset = new Vector3().subVectors(chase.position, initialBoatPos)
    this.distance = clampDistance(offset.length(), this.params.minDistanceM, this.params.maxDistanceM)
    const horizontal = Math.hypot(offset.x, offset.z)
    this.elevation = Math.atan2(offset.y, horizontal)
    this.azimuth = Math.atan2(offset.x, offset.z)
  }

  /** Begin a manual drag; subsequent updateOrbit calls move the camera. */
  beginOrbit(): void {
    this.dragging = true
    this.lastOrbitMs = this.elapsedMs
  }

  /**
   * Apply a drag delta (radians) to the orbit azimuth/elevation. Elevation is
   * clamped to [minElevationRad, MAX_ELEVATION]: the floor keeps the camera at or
   * just above the waterline so dragging down stops near parallel with the water
   * rather than swinging under the hull, and the ceiling holds off the +Y pole.
   * Clamping the accumulated state (not just the render-time guard) avoids a
   * dead-zone where dragging past the floor builds up slack you must drag back.
   */
  updateOrbit(deltaAzimuth: number, deltaElevation: number): void {
    this.azimuth += deltaAzimuth
    this.elevation = Math.min(
      MAX_ELEVATION,
      Math.max(this.params.minElevationRad, this.elevation + deltaElevation),
    )
    this.lastOrbitMs = this.elapsedMs
  }

  /** End the manual drag; the orbit pose is held until the idle timeout. */
  endOrbit(): void {
    this.dragging = false
    this.lastOrbitMs = this.elapsedMs
  }

  /** Adjust orbit distance by a wheel delta, clamped into the zoom range. */
  zoom(wheelDelta: number): void {
    this.distance = clampDistance(
      this.distance + wheelDelta * this.params.zoomSensitivity,
      this.params.minDistanceM,
      this.params.maxDistanceM,
    )
    this.lastOrbitMs = this.elapsedMs
  }

  /**
   * Advance one frame. While dragging or within orbitIdleReturnMs of the last
   * orbit input, the camera holds/tracks the orbit pose around the (moving)
   * boat. Once idle beyond that window, it eases the position back toward the
   * chase target with orbitReturnLerp; in pure chase it lerps position with
   * posLerp and swings the lookAt (heading) with headingLerp.
   */
  update(dtSeconds: number, boatPos: Vector3, yaw: number): void {
    if (!Number.isFinite(dtSeconds) || dtSeconds <= 0) return
    this.elapsedMs += dtSeconds * 1000

    // Chase pose into reused scratch (no per-frame allocation).
    chaseCameraTarget(boatPos, yaw, this.params, this.chasePos, this.chaseLook)
    const idleMs = this.elapsedMs - this.lastOrbitMs
    const orbitActive = this.dragging || idleMs < this.params.orbitIdleReturnMs

    if (orbitActive) {
      // Track the orbit pose around the boat as it moves; look at the boat.
      orbitToPosition(boatPos, this.azimuth, this.elevation, this.distance, this.orbitPos)
      this.current.position.copy(this.orbitPos)
      this.current.lookAt.copy(this.chaseLook)
      this.returningToChase = true
      this.returnError = 1
      return
    }

    // Ease back only after a real orbit. Normal boat motion must stay on the
    // quicker chase rate; inferring state from distance made every moving boat
    // look like a camera returning from orbit. Convert the 60 Hz-tuned fractions
    // to dt-aware factors so turns frame identically on 30/60/120 Hz displays.
    const posRate = this.returningToChase ? this.params.orbitReturnLerp : this.params.posLerp
    const positionFactor = frameLerpFactor(posRate, dtSeconds)
    this.current.position.lerp(this.chasePos, positionFactor)
    this.current.lookAt.lerp(this.chaseLook, frameLerpFactor(this.params.headingLerp, dtSeconds))
    if (this.returningToChase) {
      // A world-space distance can never converge to zero while the boat and
      // chase target are moving. Track the decay of the original orbit error
      // instead, so the normal chase rate reliably resumes underway.
      this.returnError *= 1 - positionFactor
      if (this.returnError < 1e-3) {
        this.returningToChase = false
        this.returnError = 0
      }
    }
  }
}
