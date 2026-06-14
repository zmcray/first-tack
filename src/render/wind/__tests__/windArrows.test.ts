import { Group, Vector3 } from 'three'
import { describe, expect, it } from 'vitest'
import { createSimulator } from '../../../sim'
import { apparentBowAngleToLocalYaw, windFromToThreeYaw } from '../../frameAdapter'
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

  it('turning the boat swings the apparent arrow but not the true arrow world yaw', () => {
    const { cue, trueArrow, apparentArrow } = mount()
    const wind = HALF_PI

    const a = frameAtHeading(0, wind)
    cue.update(1 / 60, a.frame, a.env, new Vector3())
    const trueYawA = trueArrow.rotation.y
    const apparentYawA = apparentArrow.rotation.y

    const b = frameAtHeading(HALF_PI, wind) // same wind, different heading
    cue.update(1 / 60, b.frame, b.env, new Vector3())

    expect(trueArrow.rotation.y).toBeCloseTo(trueYawA, 12) // unchanged: world direction
    expect(apparentArrow.rotation.y).not.toBeCloseTo(apparentYawA, 6) // changed: bow-relative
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
