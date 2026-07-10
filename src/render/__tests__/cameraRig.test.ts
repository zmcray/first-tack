import { Vector3 } from 'three'
import { describe, expect, it } from 'vitest'
import {
  CameraRig,
  chaseCameraTarget,
  clampDistance,
  orbitToPosition,
} from '../cameraRig'
import { RENDER_PARAMS } from '../renderParams'
import { frameLerpFactor } from '../smoothing'

const CAM = RENDER_PARAMS.camera
const HALF_PI = Math.PI / 2

const isFiniteVec = (v: Vector3): boolean =>
  Number.isFinite(v.x) && Number.isFinite(v.y) && Number.isFinite(v.z)

describe('chaseCameraTarget', () => {
  it('sits behind (+Z), above (+Y), and off to the quarter (X) at yaw 0', () => {
    const { position, lookAt } = chaseCameraTarget(new Vector3(0, 0, 0), 0)
    expect(position.z).toBeGreaterThan(0)
    expect(position.y).toBeGreaterThan(0)
    expect(position.z).toBeCloseTo(CAM.chaseBackM, 6)
    expect(position.y).toBeCloseTo(CAM.chaseUpM, 6)
    expect(position.x).toBeCloseTo(CAM.chaseSideM, 6) // quarter offset
    expect(lookAt.x).toBeCloseTo(0, 6)
    expect(lookAt.y).toBeCloseTo(CAM.lookUpM, 6)
    expect(lookAt.z).toBeCloseTo(0, 6)
  })

  it('rotates the stern-chase offset with the boat at yaw pi/2', () => {
    const { position } = chaseCameraTarget(new Vector3(0, 0, 0), HALF_PI)
    // The back offset rotates onto X and the side offset onto Z. The chase is
    // stern-dominant (back offset > side offset) so the camera stays astern of
    // the new heading — X dominates.
    expect(Math.abs(position.x)).toBeCloseTo(CAM.chaseBackM, 6)
    expect(Math.abs(position.z)).toBeCloseTo(Math.abs(CAM.chaseSideM), 6)
    expect(Math.abs(position.x)).toBeGreaterThan(Math.abs(position.z))
    expect(position.y).toBeCloseTo(CAM.chaseUpM, 6)
  })

  it('rides along when the boat translates', () => {
    const boat = new Vector3(10, 0, -20)
    const { position, lookAt } = chaseCameraTarget(boat, 0)
    expect(position.x).toBeCloseTo(10 + CAM.chaseSideM, 6)
    expect(position.z).toBeCloseTo(-20 + CAM.chaseBackM, 6)
    expect(lookAt.x).toBeCloseTo(10, 6)
    expect(lookAt.z).toBeCloseTo(-20, 6)
  })
})

describe('clampDistance', () => {
  it('clamps below min up to min', () => {
    expect(clampDistance(CAM.minDistanceM - 5)).toBe(CAM.minDistanceM)
  })

  it('clamps above max down to max', () => {
    expect(clampDistance(CAM.maxDistanceM + 50)).toBe(CAM.maxDistanceM)
  })

  it('leaves an in-range value unchanged', () => {
    const mid = (CAM.minDistanceM + CAM.maxDistanceM) / 2
    expect(clampDistance(mid)).toBe(mid)
  })
})

describe('orbitToPosition guards', () => {
  const target = new Vector3(3, 1, -4)

  it('keeps distance >= minDistanceM when asked for distance 0', () => {
    const pos = orbitToPosition(target, 0, 0, 0)
    expect(isFiniteVec(pos)).toBe(true)
    expect(pos.distanceTo(target)).toBeGreaterThanOrEqual(CAM.minDistanceM - 1e-6)
  })

  it('stays finite at the +pi/2 (straight up) pole', () => {
    const pos = orbitToPosition(target, 0, HALF_PI, 20)
    expect(isFiniteVec(pos)).toBe(true)
  })

  it('stays finite at the -pi/2 pole and negative distance', () => {
    const pos = orbitToPosition(target, 1, -HALF_PI, -10)
    expect(isFiniteVec(pos)).toBe(true)
    expect(pos.distanceTo(target)).toBeGreaterThanOrEqual(CAM.minDistanceM - 1e-6)
  })

  it('places the camera ~distance from the target in a normal case', () => {
    const pos = orbitToPosition(target, 0, 0, 20)
    expect(isFiniteVec(pos)).toBe(true)
    expect(pos.distanceTo(target)).toBeCloseTo(20, 6)
  })
})

describe('CameraRig.zoom', () => {
  it('keeps distance within [min, max] under large repeated deltas', () => {
    const rig = new CameraRig(new Vector3(0, 0, 0), 0)
    const boat = new Vector3(0, 0, 0)

    // Hammer zoom-in far past the min, then read the pose distance.
    for (let i = 0; i < 200; i++) rig.zoom(-100000)
    rig.beginOrbit()
    rig.update(1 / 60, boat, 0)
    rig.endOrbit()
    let dist = rig.current.position.distanceTo(boat)
    expect(dist).toBeGreaterThanOrEqual(CAM.minDistanceM - 1e-6)
    expect(dist).toBeLessThanOrEqual(CAM.maxDistanceM + 1e-6)

    // Hammer zoom-out far past the max.
    for (let i = 0; i < 200; i++) rig.zoom(100000)
    rig.beginOrbit()
    rig.update(1 / 60, boat, 0)
    rig.endOrbit()
    dist = rig.current.position.distanceTo(boat)
    expect(dist).toBeGreaterThanOrEqual(CAM.minDistanceM - 1e-6)
    expect(dist).toBeLessThanOrEqual(CAM.maxDistanceM + 1e-6)
  })
})

describe('CameraRig.update', () => {
  it('applies the same chase smoothing over equal time at 30 Hz and 60 Hz', () => {
    const start = new Vector3(0, 0, 0)
    const boat = new Vector3(12, 0, -8)
    const yaw = 0.65
    const at30 = new CameraRig(start, 0)
    const at60 = new CameraRig(start, 0)

    at30.update(1 / 30, boat, yaw)
    at60.update(1 / 60, boat, yaw)
    at60.update(1 / 60, boat, yaw)

    expect(at30.current.position.distanceTo(at60.current.position)).toBeLessThan(1e-9)
    expect(at30.current.lookAt.distanceTo(at60.current.lookAt)).toBeLessThan(1e-9)
  })

  it('never produces NaN over many frames with a moving boat', () => {
    const rig = new CameraRig(new Vector3(0, 0, 0), 0)
    for (let i = 0; i < 120; i++) {
      const t = i / 60
      const boat = new Vector3(Math.sin(t) * 5, 0, -t * 2)
      const yaw = Math.sin(t * 0.5)
      rig.update(1 / 60, boat, yaw)
      expect(isFiniteVec(rig.current.position)).toBe(true)
      expect(isFiniteVec(rig.current.lookAt)).toBe(true)
    }
  })

  it('eases the orbit pose back toward chase after idle > orbitIdleReturnMs', () => {
    const boat = new Vector3(0, 0, 0)
    const rig = new CameraRig(boat, 0)

    // Drag the orbit well away from the chase pose.
    rig.beginOrbit()
    rig.updateOrbit(1.2, 0.4)
    rig.update(1 / 60, boat, 0)
    rig.update(1 / 60, boat, 0)
    rig.endOrbit()

    const chase = chaseCameraTarget(boat, 0)
    const distRightAfterOrbit = rig.current.position.distanceTo(chase.position)
    // The orbit drag genuinely moved us off the chase pose.
    expect(distRightAfterOrbit).toBeGreaterThan(0.5)

    // Idle past the return window: dt large enough to cross orbitIdleReturnMs,
    // then several ease-back frames.
    const idleDt = (CAM.orbitIdleReturnMs / 1000) + 0.1
    rig.update(idleDt, boat, 0)
    for (let i = 0; i < 30; i++) rig.update(1 / 60, boat, 0)

    const distAfterEaseBack = rig.current.position.distanceTo(chase.position)
    expect(distAfterEaseBack).toBeLessThan(distRightAfterOrbit)
    expect(isFiniteVec(rig.current.position)).toBe(true)
  })

  it('holds the orbit pose while still within the idle window', () => {
    const boat = new Vector3(0, 0, 0)
    const rig = new CameraRig(boat, 0)
    rig.beginOrbit()
    rig.updateOrbit(0.8, 0.2)
    rig.update(1 / 60, boat, 0)
    const orbitPos = rig.current.position.clone()
    rig.endOrbit()

    // Still well within orbitIdleReturnMs: pose should not have eased back yet.
    rig.update(0.5, boat, 0)
    expect(rig.current.position.distanceTo(orbitPos)).toBeCloseTo(0, 6)
  })

  it('eases all the way home to the chase pose (exercises the posLerp handoff)', () => {
    const boat = new Vector3(0, 0, 0)
    const rig = new CameraRig(boat, 0)

    rig.beginOrbit()
    rig.updateOrbit(1.2, 0.4)
    rig.update(1 / 60, boat, 0)
    rig.endOrbit()

    // Idle past the return window, then run long enough to FULLY converge ...
    // crossing the 1e-3 reChasing threshold proves the posLerp arm actually ran,
    // not just the orbitReturnLerp ramp (which only ever gets "closer").
    rig.update(CAM.orbitIdleReturnMs / 1000 + 0.1, boat, 0)
    for (let i = 0; i < 800; i++) rig.update(1 / 60, boat, 0)

    const chase = chaseCameraTarget(boat, 0)
    expect(rig.current.position.distanceTo(chase.position)).toBeLessThan(1e-3)
    expect(rig.current.lookAt.distanceTo(chase.lookAt)).toBeLessThan(1e-3)
  })

  it('finishes orbit return while the boat keeps moving', () => {
    const rig = new CameraRig(new Vector3(0, 0, 0), 0)
    let boat = new Vector3(0, 0, 0)

    rig.beginOrbit()
    rig.updateOrbit(1.2, 0.4)
    rig.update(1 / 60, boat, 0)
    rig.endOrbit()

    rig.update(CAM.orbitIdleReturnMs / 1000 + 0.1, boat, 0)
    for (let i = 0; i < 400; i++) {
      boat = new Vector3(0, 0, -(i + 1) * 0.05)
      rig.update(1 / 60, boat, 0)
    }

    const before = rig.current.position.clone()
    const movedBoat = boat.clone().add(new Vector3(10, 0, 0))
    const chase = chaseCameraTarget(movedBoat, 0)
    const expected = before.clone().lerp(chase.position, frameLerpFactor(CAM.posLerp, 1 / 60))
    rig.update(1 / 60, movedBoat, 0)

    expect(rig.current.position.distanceTo(expected)).toBeLessThan(1e-9)
  })

  it('tracks a moving, turning boat from astern and above (chase steady state)', () => {
    const rig = new CameraRig(new Vector3(0, 0, 0), 0)
    let boat = new Vector3(0, 0, 0)
    for (let i = 0; i < 400; i++) {
      const t = i / 60
      boat = new Vector3(0, 0, -t * 3) // sailing forward (-Z) at ~3 m/s
      const yaw = 0.3 * Math.sin(t * 0.3) // gentle weaving turns
      rig.update(1 / 60, boat, yaw)
    }

    // Camera stays in the chase band: not flung off to the plane edge, not on
    // top of the boat, and above it.
    const horiz = Math.hypot(
      rig.current.position.x - boat.x,
      rig.current.position.z - boat.z,
    )
    expect(horiz).toBeGreaterThan(CAM.minDistanceM)
    expect(rig.current.position.distanceTo(boat)).toBeLessThan(60)
    expect(rig.current.position.y).toBeGreaterThan(boat.y + 1)

    // lookAt keeps tracking the boat horizontally (the y offset is intentional).
    const lookHoriz = Math.hypot(
      rig.current.lookAt.x - boat.x,
      rig.current.lookAt.z - boat.z,
    )
    expect(lookHoriz).toBeLessThan(5)
  })

  it('clamps a sustained downward drag at the waterline (never under the hull)', () => {
    const boat = new Vector3(0, 0, 0)
    const rig = new CameraRig(boat, 0)

    rig.beginOrbit()
    // Drag down hard, far past horizontal — without the floor this would swing
    // the camera below the boat looking up at the hull from underneath.
    for (let i = 0; i < 50; i++) rig.updateOrbit(0, -1)
    rig.update(1 / 60, boat, 0)

    // Camera holds at/above the boat's height (near parallel with the water).
    expect(rig.current.position.y).toBeGreaterThanOrEqual(boat.y - 1e-6)
    expect(isFiniteVec(rig.current.position)).toBe(true)
  })
})
