import type { Object3D } from 'three'
import { Vector3 } from 'three'
import { describe, expect, it } from 'vitest'
import { createSimulator, toRad } from '../../../sim'
import { apparentBowAngleToLocalYaw } from '../../frameAdapter'
import { createProceduralSloop } from '../../boat/proceduralSloop'
import { RENDER_PARAMS } from '../../renderParams'
import { createSailTelltalesCue } from '../sailTelltales'

const collectTelltales = (rig: ReturnType<typeof createProceduralSloop>): Object3D[] => {
  const out: Object3D[] = []
  rig.root.traverse((o) => {
    if (o.name === 'telltale') out.push(o)
  })
  return out
}

/** A real frame with the luffing flag forced, to isolate the telltale behavior. */
const frameWithLuff = (luffing: boolean) => {
  const sim = createSimulator({ env: { windFromRad: Math.PI / 2, windSpeedMs: 6 } })
  sim.stepN(10)
  const base = sim.frame()
  return { ...base, luffing }
}

describe('sail telltales', () => {
  it('finds the streamers the procedural sloop placed on the main + jib', () => {
    const rig = createProceduralSloop()
    createSailTelltalesCue(rig)
    expect(collectTelltales(rig).length).toBe(5) // 3 on the boom, 2 on the jib
  })

  it('streams flat (no lift) toward the apparent-wind side when flying', () => {
    const rig = createProceduralSloop()
    const cue = createSailTelltalesCue(rig)
    const frame = frameWithLuff(false)
    cue.update(1 / 60, frame, { windSpeedMs: 6, windFromRad: Math.PI / 2 }, new Vector3())
    const t = collectTelltales(rig)[0]
    expect(t.rotation.x).toBeCloseTo(0, 12) // lying flat, attached flow
    expect(t.rotation.y).toBeCloseTo(
      apparentBowAngleToLocalYaw(frame.apparent.angleRad) * RENDER_PARAMS.windViz.telltale.streamFactor,
      12,
    )
  })

  it('breaks and lifts the instant the sail luffs', () => {
    const rig = createProceduralSloop()
    const cue = createSailTelltalesCue(rig)
    cue.update(1 / 60, frameWithLuff(true), { windSpeedMs: 6, windFromRad: Math.PI / 2 }, new Vector3())
    const t = collectTelltales(rig)[0]
    expect(t.rotation.x).toBeCloseTo(-toRad(RENDER_PARAMS.windViz.telltale.luffLiftDeg), 12)
  })

  it('toggles visibility and disposes without freeing the rig-owned meshes', () => {
    const rig = createProceduralSloop()
    const cue = createSailTelltalesCue(rig)
    const telltales = collectTelltales(rig)
    cue.setVisible(false)
    expect(telltales.every((t) => !t.visible)).toBe(true)
    cue.setVisible(true)
    expect(telltales.every((t) => t.visible)).toBe(true)
    expect(() => cue.dispose()).not.toThrow()
  })
})
