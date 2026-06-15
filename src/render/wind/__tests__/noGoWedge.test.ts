import { CircleGeometry, Group, Mesh, MeshBasicMaterial, Scene, Vector3 } from 'three'
import { describe, expect, it } from 'vitest'
import { createSimulator, NO_GO_HALF_ANGLE_RAD } from '../../../sim'
import { windFromToThreeYaw } from '../../frameAdapter'
import { RENDER_PARAMS } from '../../renderParams'
import { createNoGoWedgeCue } from '../noGoWedge'

const HALF_PI = Math.PI / 2

const mount = () => {
  const scene = new Scene()
  const cue = createNoGoWedgeCue(scene)
  const group = scene.getObjectByName('no-go-wedge') as Group
  const mesh = group.children[0] as Mesh
  return { scene, cue, group, mesh }
}

const aFrame = () => {
  const sim = createSimulator()
  sim.stepN(10)
  return sim.frame()
}

describe('no-go wedge', () => {
  it('spans exactly +/-NO_GO_HALF_ANGLE_RAD, sourced from the sim (not a literal)', () => {
    const { mesh } = mount()
    const geo = mesh.geometry as CircleGeometry
    expect(geo.parameters.thetaLength).toBeCloseTo(2 * NO_GO_HALF_ANGLE_RAD, 12)
    // Bisector centered on local -Z (so windFromToThreeYaw aims it at the wind).
    expect(geo.parameters.thetaStart).toBeCloseTo(HALF_PI - NO_GO_HALF_ANGLE_RAD, 12)
  })

  it('is a translucent overlay that does not occlude (depthWrite off)', () => {
    const { mesh } = mount()
    const mat = mesh.material as MeshBasicMaterial
    expect(mat.transparent).toBe(true)
    expect(mat.depthWrite).toBe(false)
    expect(mesh.rotation.x).toBeCloseTo(-HALF_PI, 12) // laid flat on the water
  })

  it('aims its bisector at the wind FROM direction via the frame adapter', () => {
    const { cue, group } = mount()
    cue.update(1 / 60, aFrame(), { windSpeedMs: 6, windFromRad: HALF_PI }, new Vector3())
    expect(group.rotation.y).toBeCloseTo(windFromToThreeYaw(HALF_PI), 12)
    // A different wind direction re-aims it.
    cue.update(1 / 60, aFrame(), { windSpeedMs: 6, windFromRad: -HALF_PI }, new Vector3())
    expect(group.rotation.y).toBeCloseTo(windFromToThreeYaw(-HALF_PI), 12)
  })

  it('recenters on the boat each frame, sitting just above the waterline', () => {
    const { cue, group } = mount()
    cue.update(1 / 60, aFrame(), { windSpeedMs: 6, windFromRad: 0 }, new Vector3(12, 0, -7))
    expect(group.position.x).toBe(12)
    expect(group.position.z).toBe(-7)
    expect(group.position.y).toBeCloseTo(RENDER_PARAMS.windViz.wedge.yOffsetM, 12)
  })

  it('toggles visibility and disposes without throwing', () => {
    const { cue, group } = mount()
    cue.setVisible(false)
    expect(group.visible).toBe(false)
    cue.setVisible(true)
    expect(group.visible).toBe(true)
    expect(() => cue.dispose()).not.toThrow()
  })
})
