import { PerspectiveCamera, Vector3 } from 'three'
import { RENDER_PARAMS } from './renderParams'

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
export const chaseCameraTarget = (
  boatPos: Vector3,
  yaw: number,
  params: typeof RENDER_PARAMS.camera = RENDER_PARAMS.camera,
): { position: Vector3; lookAt: Vector3 } => {
  const offset = new Vector3(0, params.chaseUpM, params.chaseBackM)
  // Rotate the stern-ward offset by the boat's yaw so it stays astern.
  offset.applyAxisAngle(new Vector3(0, 1, 0), yaw)
  const position = new Vector3().addVectors(boatPos, offset)
  const lookAt = new Vector3(boatPos.x, boatPos.y + params.lookUpM, boatPos.z)
  return { position, lookAt }
}

/** Clamp a camera distance into the zoom range. */
export const clampDistance = (
  distance: number,
  min: number = RENDER_PARAMS.camera.minDistanceM,
  max: number = RENDER_PARAMS.camera.maxDistanceM,
): number => Math.min(max, Math.max(min, distance))

/** Smallest gap kept between the orbit elevation and the poles (radians). */
const ELEVATION_POLE_MARGIN = 0.05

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
): Vector3 => {
  const safeDistance = Math.max(
    RENDER_PARAMS.camera.minDistanceM,
    Number.isFinite(distance) ? distance : RENDER_PARAMS.camera.minDistanceM,
  )
  const limit = Math.PI / 2 - ELEVATION_POLE_MARGIN
  const safeElevation = Math.min(
    limit,
    Math.max(-limit, Number.isFinite(elevation) ? elevation : 0),
  )
  const safeAzimuth = Number.isFinite(azimuth) ? azimuth : 0
  const horizontal = Math.cos(safeElevation) * safeDistance
  const x = target.x + horizontal * Math.sin(safeAzimuth)
  const y = target.y + safeDistance * Math.sin(safeElevation)
  const z = target.z + horizontal * Math.cos(safeAzimuth)
  return new Vector3(x, y, z)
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
  /** Orbit spherical state around the boat. */
  private azimuth: number
  private elevation: number
  private distance: number

  constructor(initialBoatPos: Vector3, initialYaw: number) {
    this.params = RENDER_PARAMS.camera
    this.elapsedMs = 0
    this.lastOrbitMs = Number.NEGATIVE_INFINITY
    this.dragging = false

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

  /** Apply a drag delta (radians) to the orbit azimuth/elevation. */
  updateOrbit(deltaAzimuth: number, deltaElevation: number): void {
    this.azimuth += deltaAzimuth
    this.elevation += deltaElevation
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
    this.elapsedMs += dtSeconds * 1000

    const chase = chaseCameraTarget(boatPos, yaw, this.params)
    const idleMs = this.elapsedMs - this.lastOrbitMs
    const orbitActive = this.dragging || idleMs < this.params.orbitIdleReturnMs

    if (orbitActive) {
      // Track the orbit pose around the boat as it moves; look at the boat.
      const orbitPos = orbitToPosition(boatPos, this.azimuth, this.elevation, this.distance)
      this.current.position.copy(orbitPos)
      this.current.lookAt.copy(chase.lookAt)
      return
    }

    // Ease-back: lerp the position toward the chase pose, and once we are
    // essentially home, keep tracking it with the gentle chase smoothing.
    const reChasing = this.current.position.distanceTo(chase.position) < 1e-3
    const posRate = reChasing ? this.params.posLerp : this.params.orbitReturnLerp
    this.current.position.lerp(chase.position, posRate)
    this.current.lookAt.lerp(chase.lookAt, this.params.headingLerp)
  }
}
