import { Group, Quaternion, Vector3 } from 'three'
import { describe, expect, it } from 'vitest'
import { createSimulator } from '../../../sim'
import { apparentBowAngleToLocalYaw, headingToThreeYaw, windFromToThreeYaw } from '../../frameAdapter'
import { createProceduralSloop } from '../../boat/proceduralSloop'
import { createApparentWindArrowCue, createTrueWindArrowCue } from '../windArrows'

const HALF_PI = Math.PI / 2

const mount = () => {
  const rig = createProceduralSloop()
  const trueCue = createTrueWindArrowCue(rig)
  const apparentCue = createApparentWindArrowCue(rig)
  const trueArrow = rig.root.getObjectByName('true-wind-arrow') as Group
  const apparentArrow = rig.root.getObjectByName('apparent-wind-arrow') as Group
  return { rig, trueCue, apparentCue, trueArrow, apparentArrow }
}

/** A frame at a given heading; at rest the apparent wind equals the true wind. */
const frameAtHeading = (heading: number, windFromRad: number) => {
  const sim = createSimulator({ initial: { heading }, env: { windFromRad, windSpeedMs: 6 } })
  return { frame: sim.frame(), env: sim.env }
}

describe('wind arrows', () => {
  it('lands each cue on its own layer (true = arrows, apparent = apparent)', () => {
    const { trueCue, apparentCue } = mount()
    expect(trueCue.layer).toBe('arrows')
    expect(apparentCue.layer).toBe('apparent')
  })

  it('decouples by parenting: true above the yaw group, apparent under it', () => {
    const { rig, trueArrow, apparentArrow } = mount()
    // True arrow follows position (root) but NOT heading (yaw).
    expect(trueArrow.parent).toBe(rig.root)
    // Apparent arrow inherits heading (under yaw).
    expect(apparentArrow.parent).toBe(rig.yaw)
  })

  it('aims the true arrow at the world wind direction via the adapter', () => {
    const { trueCue, trueArrow } = mount()
    const { frame, env } = frameAtHeading(0, HALF_PI)
    trueCue.update(1 / 60, frame, env, new Vector3())
    expect(trueArrow.rotation.y).toBeCloseTo(windFromToThreeYaw(env.windFromRad), 12)
  })

  it('aims the apparent arrow at the bow-relative apparent angle via the adapter', () => {
    const { apparentCue, apparentArrow } = mount()
    const { frame, env } = frameAtHeading(0, HALF_PI)
    apparentCue.update(1 / 60, frame, env, new Vector3())
    expect(apparentArrow.rotation.y).toBeCloseTo(apparentBowAngleToLocalYaw(frame.apparent.angleRad), 12)
  })

  it('decouples via parenting: turning the boat rotates the apparent arrow, not the true arrow', () => {
    // Set both arrows once, then rotate the yaw group directly (simulating a
    // heading change) WITHOUT re-running update. This isolates the parenting
    // effect: the true arrow (under root) must hold its world bearing, the
    // apparent arrow (under yaw) must swing with the hull.
    const { rig, trueCue, apparentCue, trueArrow, apparentArrow } = mount()
    const worldYaw = (o: Group): Quaternion => {
      rig.root.updateMatrixWorld(true)
      return o.getWorldQuaternion(new Quaternion())
    }

    const a = frameAtHeading(0, HALF_PI)
    trueCue.update(1 / 60, a.frame, a.env, new Vector3())
    apparentCue.update(1 / 60, a.frame, a.env, new Vector3())
    const trueBefore = worldYaw(trueArrow)
    const apparentBefore = worldYaw(apparentArrow)

    rig.yaw.rotation.y = headingToThreeYaw(HALF_PI) // boat turns 90 deg, no re-update

    expect(worldYaw(trueArrow).angleTo(trueBefore)).toBeCloseTo(0, 6) // true: not under yaw
    expect(worldYaw(apparentArrow).angleTo(apparentBefore)).toBeGreaterThan(0.1) // apparent: under yaw
  })

  it('grows the apparent arrow with apparent wind speed', () => {
    const { apparentCue, apparentArrow } = mount()
    const calm = frameAtHeading(0, HALF_PI)
    // Patch a higher apparent speed onto a real frame to isolate the scaling.
    const windy = { ...calm.frame, apparent: { ...calm.frame.apparent, speed: calm.frame.apparent.speed + 5 } }
    apparentCue.update(1 / 60, calm.frame, calm.env, new Vector3())
    const calmScale = apparentArrow.scale.z
    apparentCue.update(1 / 60, windy, calm.env, new Vector3())
    expect(apparentArrow.scale.z).toBeGreaterThan(calmScale)
  })

  it('toggles and disposes each cue independently', () => {
    const { trueCue, apparentCue, trueArrow, apparentArrow } = mount()
    // The apparent arrow can be hidden while the true arrow stays shown.
    trueCue.setVisible(true)
    apparentCue.setVisible(false)
    expect(trueArrow.visible).toBe(true)
    expect(apparentArrow.visible).toBe(false)
    trueCue.setVisible(false)
    apparentCue.setVisible(true)
    expect(trueArrow.visible).toBe(false)
    expect(apparentArrow.visible).toBe(true)
    expect(() => {
      trueCue.dispose()
      apparentCue.dispose()
    }).not.toThrow()
  })
})
