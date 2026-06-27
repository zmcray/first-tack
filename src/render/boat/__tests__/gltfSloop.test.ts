import { describe, expect, it } from 'vitest'
import { Group, Object3D } from 'three'
import gltfSource from '../../../../public/models/first-tack-sloop.gltf?raw'
import { createGltfSloopRig, DEFAULT_GLTF_SLOOP_URL, GltfSloopRigError, loadGltfSloopRig } from '../gltfSloop'
import { RIG_NODE_NAMES, validateRig } from '../rigContract'

const addNamed = (parent: Object3D, name: string): Group => {
  const node = new Group()
  node.name = name
  parent.add(node)
  return node
}

const separatedSloopRoot = (): Group => {
  const root = new Group()
  root.name = 'first-tack-sloop'
  addNamed(root, 'hull')
  addNamed(root, 'mast')
  addNamed(root, 'mastheadMount')
  const boom = addNamed(root, 'boom')
  addNamed(boom, 'mainsail')
  const jib = addNamed(root, 'jib')
  addNamed(jib, 'jibSail')
  const rudder = addNamed(root, 'rudder')
  addNamed(rudder, 'tiller')
  return root
}

describe('createGltfSloopRig', () => {
  it('wraps a validated GLTF tree in the renderer transform hierarchy', () => {
    const source = separatedSloopRoot()
    const rig = createGltfSloopRig(source)

    expect(rig.yaw.parent).toBe(rig.root)
    expect(rig.heel.parent).toBe(rig.yaw)
    expect(source.parent).toBe(rig.heel)
    expect(validateRig(rig.root)).toEqual({ ok: true, missing: [] })
  })

  it('returns live handles from the named separated nodes', () => {
    const source = separatedSloopRoot()
    const rig = createGltfSloopRig(source)

    expect(rig.boom).toBe(source.getObjectByName('boom'))
    expect(rig.jib).toBe(source.getObjectByName('jib'))
    expect(rig.rudder).toBe(source.getObjectByName('rudder'))
    expect(rig.mastheadMount).toBe(source.getObjectByName('mastheadMount'))
    expect(rig.mainsail).toBe(source.getObjectByName('mainsail'))
    expect(rig.jibSail).toBe(source.getObjectByName('jibSail'))
  })

  it('fails before adaptation when the source model misses contract nodes', () => {
    const source = separatedSloopRoot()
    source.remove(source.getObjectByName('rudder')!)
    source.remove(source.getObjectByName('mastheadMount')!)

    expect(() => createGltfSloopRig(source)).toThrow(GltfSloopRigError)
    try {
      createGltfSloopRig(source)
    } catch (error) {
      expect(error).toBeInstanceOf(GltfSloopRigError)
      expect((error as GltfSloopRigError).missing).toEqual(['mastheadMount', 'rudder'])
    }
  })
})

describe('loadGltfSloopRig', () => {
  it('loads the default first-party GLTF source URL through an injectable loader', async () => {
    let requestedUrl = ''
    const loader = {
      load(url: string, onLoad: (gltf: { scene: Object3D }) => void) {
        requestedUrl = url
        onLoad({ scene: separatedSloopRoot() })
      },
    }

    const rig = await loadGltfSloopRig(undefined, loader)
    expect(requestedUrl).toBe(DEFAULT_GLTF_SLOOP_URL)
    expect(rig.boom.name).toBe('boom')
  })

  it('rejects loader errors without masking the original failure', async () => {
    const failure = new Error('network unavailable')
    const loader = {
      load(_url: string, _onLoad: (gltf: { scene: Object3D }) => void, _onProgress: unknown, onError: (error: unknown) => void) {
        onError(failure)
      },
    }

    await expect(loadGltfSloopRig('/broken.gltf', loader)).rejects.toBe(failure)
  })
})

describe('first-party GLTF source', () => {
  it('ships the separated rig contract names in the public source file', () => {
    const source = JSON.parse(gltfSource) as { nodes: Array<{ name?: string }> }
    const names = source.nodes.map((node) => node.name)

    expect(names).toEqual(expect.arrayContaining([...RIG_NODE_NAMES, 'mainsail', 'jibSail', 'tiller']))
  })
})
