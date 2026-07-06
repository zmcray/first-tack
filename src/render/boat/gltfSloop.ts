import { Group, Object3D } from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import type { BoatRig } from './rigContract'
import { validateRig } from './rigContract'

export const DEFAULT_GLTF_SLOOP_URL = '/models/first-tack-sloop.gltf'

export class GltfSloopRigError extends Error {
  readonly missing: string[]

  constructor(missing: string[]) {
    super(`GLTF sloop is missing required rig node(s): ${missing.join(', ')}`)
    this.name = 'GltfSloopRigError'
    this.missing = missing
  }
}

const requireNode = (root: Object3D, name: string): Object3D => {
  const node = root.getObjectByName(name)
  if (!node) throw new GltfSloopRigError([name])
  return node
}

/**
 * Adapt a loaded model tree into the renderer's transform hierarchy. The model
 * itself stays under `heel`, so validated contract node names remain searchable
 * while yaw/heel/world position stay controlled by the renderer.
 */
export const createGltfSloopRig = (modelRoot: Object3D): BoatRig => {
  const validation = validateRig(modelRoot)
  if (!validation.ok) throw new GltfSloopRigError(validation.missing)

  const root = new Group()
  root.name = 'boatRoot'
  const yaw = new Group()
  yaw.name = 'boatYaw'
  const heel = new Group()
  heel.name = 'boatHeel'
  root.add(yaw)
  yaw.add(heel)
  heel.add(modelRoot)

  return {
    root,
    yaw,
    heel,
    mastheadMount: requireNode(modelRoot, 'mastheadMount'),
    boom: requireNode(modelRoot, 'boom'),
    jib: requireNode(modelRoot, 'jib'),
    rudder: requireNode(modelRoot, 'rudder'),
    mainsail: modelRoot.getObjectByName('mainsail'),
    jibSail: modelRoot.getObjectByName('jibSail'),
    // Optional port-belly twins; a GLTF that ships only single sails falls
    // back to the legacy signed-scale mirror in boatView.
    mainsailPort: modelRoot.getObjectByName('mainsailPort'),
    jibSailPort: modelRoot.getObjectByName('jibSailPort'),
  }
}

export interface GltfSloopLoader {
  load(
    url: string,
    onLoad: (gltf: { scene: Object3D }) => void,
    onProgress?: (event: ProgressEvent) => void,
    onError?: (error: unknown) => void,
  ): void
}

export const loadGltfSloopRig = (
  url = DEFAULT_GLTF_SLOOP_URL,
  loader: GltfSloopLoader = new GLTFLoader(),
): Promise<BoatRig> =>
  new Promise((resolve, reject) => {
    loader.load(
      url,
      (gltf) => {
        try {
          resolve(createGltfSloopRig(gltf.scene))
        } catch (error) {
          reject(error)
        }
      },
      undefined,
      reject,
    )
  })
