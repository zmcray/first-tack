import { Mesh, Raycaster, Vector3 } from 'three'
import { describe, expect, it } from 'vitest'
import { createIslands } from '../islands'

const meshes = (root: ReturnType<typeof createIslands>): Mesh[] => {
  const found: Mesh[] = []
  root.traverse((object) => {
    if (object instanceof Mesh) found.push(object)
  })
  return found
}

const positionValues = (mesh: Mesh): number[] =>
  Array.from(mesh.geometry.getAttribute('position').array as ArrayLike<number>)

const sceneSignature = (root: ReturnType<typeof createIslands>) => {
  const signature: unknown[] = []
  root.traverse((object) => {
    signature.push({
      name: object.name,
      kind: object.userData['kind'] ?? null,
      position: object.position.toArray(),
      rotation: [object.rotation.x, object.rotation.y, object.rotation.z],
      scale: object.scale.toArray(),
      geometry: object instanceof Mesh ? positionValues(object) : null,
    })
  })
  return signature
}

describe('createIslands', () => {
  it('builds deterministic, finite, irregular layered terrain', () => {
    const first = createIslands()
    const second = createIslands()

    expect(first.children).toHaveLength(8)
    expect(second.children.map((island) => island.name)).toEqual(first.children.map((island) => island.name))

    for (let i = 0; i < first.children.length; i++) {
      const island = first.children[i]
      const twin = second.children[i]
      const sand = island.getObjectByName('terrain-sand') as Mesh | undefined
      const wetShore = island.getObjectByName('shore-wet') as Mesh | undefined
      const vegetation = island.getObjectByName('terrain-vegetation') as Mesh | undefined

      expect(sand).toBeInstanceOf(Mesh)
      expect(wetShore).toBeInstanceOf(Mesh)
      expect(vegetation).toBeInstanceOf(Mesh)

      const positions = positionValues(sand!)
      expect(positions.every(Number.isFinite)).toBe(true)
      expect(positions).toEqual(positionValues(twin.getObjectByName('terrain-sand') as Mesh))

      // The outer terrain ring sits below the waterline. Its varying radii prove
      // the shoreline is an organic radial profile, not a regular cone/cylinder.
      const position = sand!.geometry.getAttribute('position')
      const shorelineRadii: number[] = []
      for (let vertex = 0; vertex < position.count; vertex++) {
        if (position.getY(vertex) < -0.4) {
          shorelineRadii.push(Math.hypot(position.getX(vertex), position.getZ(vertex)))
        }
      }
      expect(shorelineRadii.length).toBeGreaterThan(12)
      expect(Math.max(...shorelineRadii) - Math.min(...shorelineRadii)).toBeGreaterThan(2)
    }
  })

  it('consolidates every curved palm crown to one mesh and keeps the scene bounded', () => {
    const islands = createIslands()
    const palms = islands.children.flatMap((island) =>
      island.children.filter((child) => child.userData['kind'] === 'palm'),
    )

    expect(palms).toHaveLength(52)
    for (const palm of palms) {
      const crown = palm.getObjectByName('palm-crown') as Mesh | undefined
      expect(crown).toBeInstanceOf(Mesh)
      expect(palm.children.filter((child) => child.name === 'palm-crown')).toHaveLength(1)
      expect(positionValues(crown!).every(Number.isFinite)).toBe(true)

      const position = crown!.geometry.getAttribute('position')
      const heights = Array.from({ length: position.count }, (_, i) => position.getY(i))
      expect(Math.max(...heights) - Math.min(...heights)).toBeGreaterThan(0.5)
    }

    // 52 palms at two meshes each, plus four consolidated terrain/detail meshes
    // per island. The old plane-per-frond build exceeded 380 meshes.
    expect(meshes(islands).length).toBeLessThanOrEqual(140)
  })

  it('reproduces the complete island, palm, and crown layout from its fixed seeds', () => {
    expect(sceneSignature(createIslands())).toEqual(sceneSignature(createIslands()))
  })

  it('seats every palm base on the highest rendered terrain layer', () => {
    const islands = createIslands()
    const down = new Vector3(0, -1, 0)
    const ray = new Raycaster()

    for (const island of islands.children) {
      island.updateMatrixWorld(true)
      const terrain = ['terrain-sand', 'shore-wet', 'terrain-vegetation'].map((name) =>
        island.getObjectByName(name) as Mesh,
      )
      const palms = island.children.filter((child) => child.userData['kind'] === 'palm')

      for (const palm of palms) {
        const base = palm.getWorldPosition(new Vector3())
        ray.set(new Vector3(base.x, 100, base.z), down)
        const hit = ray.intersectObjects(terrain, false)[0]
        expect(hit).toBeDefined()
        expect(base.y).toBeCloseTo(hit.point.y, 4)
      }
    }
  })
})
