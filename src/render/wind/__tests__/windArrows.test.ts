import { Group, Quaternion, Vector3 } from 'three'
import { describe, expect, it } from 'vitest'
import { createSimulator } from '../../../sim'
import { apparentBowAngleToLocalYaw, headingToThreeYaw, windFromToThreeYaw } from '../../frameAdapter'
import { createProceduralSloop } from '../../boat/proceduralSloop'
import { createWindArrowsCue } from '../windArrows'

const HALF_PI = Math.PI / 2

const mount = () => {
  const rig = createProceduralSloop()
  const cue = createWindArrowsCue(rig)
  const trueArrow = rig.root.getObjectByName('true-wind-arrow') as Group
  const apparentArrow = rig.root.getObjectByName('apparent-wind-arrow') as Group
  return { rig, cue, trueArrow, apparentArrow }
}

/** A frame at a given heading; at rest the apparent wind equals the true wind. */
const frameAtHeading = (heading: number, windFromRad: number) => {
  const sim = createSimulator({ initial: { heading }, env: { windFromRad, windSpeedMs: 6 } })
  return { frame: sim.frame(), env: sim.env }
}

describe('wind arrows', () => {
  it('decouples by parenting: true above the yaw group, apparent under it', () => {
    const { rig, trueArrow, apparentArrow } = mount()
    // True arrow follows position (root) but NOT heading (yaw).
    expect(trueArrow.parent).toBe(rig.root)
    // Apparent arrow inherits heading (under yaw).
    expect(apparentArrow.parent).toBe(rig.yaw)
  })

  it('aims the true arrow at the world wind direction via the adapter', () => {
    const { cue, trueArrow } = mount()
    const { frame, env } = frameAtHeading(0, HALF_PI)
    cue.update(1 / 60, frame, env, new Vector3())
    expect(trueArrow.rotation.y).toBeCloseTo(windFromToThreeYaw(env.windFromRad), 12)
  })

  it('aims the apparent arrow at the bow-relative apparent angle via the adapter', () => {
    const { cue, apparentArrow } = mount()
    const { frame, env } = frameAtHeading(0, HALF_PI)
    cue.update(1 / 60, frame, env, new Vector3())
    expect(apparentArrow.rotation.y).toBeCloseTo(apparentBowAngleToLocalYaw(frame.apparent.angleRad), 12)
  })

  it('decouples via parenting: turning the boat rotates the apparent arrow, not the true arrow', () => {
    // Set both arrows once, then rotate the yaw group directly (simulating a
    // heading change) WITHOUT re-running update. This isolates the parenting
    // effect: the true arrow (under root) must hold its world bearing, the
    // apparent arrow (under yaw) must swing with the hull. Asserting world
    // orientation would pass even if both were parented wrong only if we also
    // re-updated — here we don't, so the parenting is what's under test.
    const { rig, cue, trueArrow, apparentArrow } = mount()
    const worldYaw = (o: Group): Quaternion => {
      rig.root.updateMatrixWorld(true)
      return o.getWorldQuaternion(new Quaternion())
    }

    const a = frameAtHeading(0, HALF_PI)
    cue.update(1 / 60, a.frame, a.env, new Vector3())
    const trueBefore = worldYaw(trueArrow)
    const apparentBefore = worldYaw(apparentArrow)

    rig.yaw.rotation.y = headingToThreeYaw(HALF_PI) // boat turns 90 deg, no re-update

    expect(worldYaw(trueArrow).angleTo(trueBefore)).toBeCloseTo(0, 6) // true: not under yaw
    expect(worldYaw(apparentArrow).angleTo(apparentBefore)).toBeGreaterThan(0.1) // apparent: under yaw
  })

  it('grows the apparent arrow with apparent wind speed', () => {
    const { cue, apparentArrow } = mount()
    const calm = frameAtHeading(0, HALF_PI)
    // Patch a higher apparent speed onto a real frame to isolate the scaling.
    const windy = { ...calm.frame, apparent: { ...calm.frame.apparent, speed: calm.frame.apparent.speed + 5 } }
    cue.update(1 / 60, calm.frame, calm.env, new Vector3())
    const calmScale = apparentArrow.scale.z
    cue.update(1 / 60, windy, calm.env, new Vector3())
    expect(apparentArrow.scale.z).toBeGreaterThan(calmScale)
  })

  it('toggles both arrows together and disposes cleanly', () => {
    const { cue, trueArrow, apparentArrow } = mount()
    cue.setVisible(false)
    expect(trueArrow.visible).toBe(false)
    expect(apparentArrow.visible).toBe(false)
    cue.setVisible(true)
    expect(trueArrow.visible && apparentArrow.visible).toBe(true)
    expect(() => cue.dispose()).not.toThrow()
  })
})
