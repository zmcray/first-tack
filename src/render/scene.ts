import { ACESFilmicToneMapping, Mesh, Scene, WebGLRenderer } from 'three'
import type { Material, PerspectiveCamera, Vector3 } from 'three'
import { createBoatView, type BoatView } from './boat/boatView'
import { createProceduralSloop } from './boat/proceduralSloop'
import { CameraRig, createPerspectiveCamera } from './cameraRig'
import { createBuoys } from './buoys'
import { RENDER_PARAMS } from './renderParams'
import { createFog, createSky } from './sky'
import { createWater, type WaterHandles } from './water'

/**
 * Everything a render loop and the React mount need to drive and tear down the
 * scene. Assembled once per mount; `dispose()` releases ALL GPU resources so a
 * StrictMode double-mount or a WebGL context loss never leaks or double-runs.
 *
 *   renderer ─┐
 *   scene ────┼─ sky+lights, fog, water, buoys, boat rig
 *   camera ───┘   driven each frame by cameraRig + boatView + water.update
 */
export interface SceneHandles {
  readonly renderer: WebGLRenderer
  readonly scene: Scene
  readonly camera: PerspectiveCamera
  readonly cameraRig: CameraRig
  readonly boatView: BoatView
  readonly water: WaterHandles
  resize(width: number, height: number): void
  dispose(): void
}

const pixelRatio = (): number =>
  Math.min(window.devicePixelRatio || 1, RENDER_PARAMS.renderer.maxPixelRatio)

const disposeMaterial = (material: Material | Material[]): void => {
  for (const m of Array.isArray(material) ? material : [material]) m.dispose()
}

export const createScene = (
  canvas: HTMLCanvasElement,
  initialBoatPos: Vector3,
  initialYaw: number,
): SceneHandles => {
  const renderer = new WebGLRenderer({ canvas, antialias: true })
  renderer.toneMapping = ACESFilmicToneMapping
  renderer.toneMappingExposure = RENDER_PARAMS.renderer.toneMappingExposure
  renderer.shadowMap.enabled = RENDER_PARAMS.renderer.shadows // false (eng review 6A)
  renderer.setPixelRatio(pixelRatio())
  renderer.setSize(canvas.clientWidth || window.innerWidth, canvas.clientHeight || window.innerHeight)

  const scene = new Scene()
  scene.fog = createFog()

  const sky = createSky()
  scene.add(sky.sky, sky.sunLight, sky.hemiLight)

  const water = createWater(sky.sun)
  scene.add(water.water)

  scene.add(createBuoys())

  const rig = createProceduralSloop()
  scene.add(rig.root)
  const boatView = createBoatView(rig)

  const aspect = (canvas.clientWidth || window.innerWidth) / (canvas.clientHeight || window.innerHeight)
  const camera = createPerspectiveCamera(aspect)
  const cameraRig = new CameraRig(initialBoatPos, initialYaw)

  return {
    renderer,
    scene,
    camera,
    cameraRig,
    boatView,
    water,
    resize(width, height) {
      camera.aspect = width / height
      camera.updateProjectionMatrix()
      renderer.setPixelRatio(pixelRatio())
      renderer.setSize(width, height)
    },
    dispose() {
      // Release every geometry/material in the graph, then the renderer's GPU
      // resources. Deliberately NOT forceContextLoss(): React StrictMode (and
      // the context-restore rebuild) reuse the SAME <canvas>, and force-losing
      // its context poisons it so the next `new WebGLRenderer` gets a dead
      // context and throws. dispose() frees resources; the canvas's context
      // survives for the remount to reuse.
      scene.traverse((obj) => {
        if (obj instanceof Mesh) {
          obj.geometry.dispose()
          disposeMaterial(obj.material)
        }
      })
      scene.clear()
      renderer.dispose()
    },
  }
}
