import { ACESFilmicToneMapping, Mesh, PMREMGenerator, Scene, Texture, WebGLRenderer } from 'three'
import type { Material, PerspectiveCamera, ShaderMaterial, Vector3 } from 'three'
import { createBoatView, type BoatView } from './boat/boatView'
import { createProceduralSloop } from './boat/proceduralSloop'
import { CameraRig, createPerspectiveCamera } from './cameraRig'
import { createBuoys } from './buoys'
import { createIslands } from './islands'
import { RENDER_PARAMS } from './renderParams'
import { createOcean, type OceanHandles } from './ocean'
import { createFog, createSky } from './sky'
import { createWindViz, type WindVizHandles } from './windViz'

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
  readonly water: OceanHandles
  readonly windViz: WindVizHandles
  resize(width: number, height: number): void
  dispose(): void
}

const pixelRatio = (): number =>
  Math.min(window.devicePixelRatio || 1, RENDER_PARAMS.renderer.maxPixelRatio)

const disposeMaterial = (material: Material | Material[]): void => {
  for (const m of Array.isArray(material) ? material : [material]) {
    // ShaderMaterials (the ocean) hold textures in uniforms that m.dispose()
    // does NOT free: the procedural ripple-normal and foam tiles, and the
    // reflection target's colour attachment. Free them here or they leak GPU
    // memory on every StrictMode remount / context-restore rebuild. (The
    // ocean's own dispose() additionally frees the render target itself, which
    // is not reachable through any material.)
    const uniforms = (m as ShaderMaterial).uniforms
    if (uniforms) {
      for (const name in uniforms) {
        const value = uniforms[name]?.value
        if (value instanceof Texture) value.dispose()
      }
    }
    m.dispose()
  }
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

  // Image-based lighting. Bake the analytic sky dome into a prefiltered
  // environment map and hang it on scene.environment, so every boat
  // MeshStandardMaterial is lit by the whole golden-hour sky ... warm
  // reflections on the gelcoat, a soft sky-gradient across the sails, and real
  // form-shading on the rounded topsides. WITHOUT this the boat sees only one
  // near-horizontal sun (which back-lights it) plus a flat hemisphere fill, so
  // its near side reads as uniform matte cardboard.
  //
  // The dome is baked in isolation (its own scene) so the env map is pure sky,
  // never the water or the boat reflecting themselves, then reparented into the
  // live scene. The bake's far plane MUST reach the SKY_SCALE=10000 dome
  // (PMREMGenerator's default far is 100 and would capture nothing).
  const pmrem = new PMREMGenerator(renderer)
  const skyBakeScene = new Scene()
  skyBakeScene.add(sky.sky)
  const envTarget = pmrem.fromScene(skyBakeScene, 0, 1, 20000)
  scene.environment = envTarget.texture
  pmrem.dispose()

  scene.add(sky.sky, sky.sunLight, sky.hemiLight) // moves sky.sky out of skyBakeScene

  const water = createOcean(sky.sun)
  scene.add(water.mesh)

  scene.add(createBuoys())
  scene.add(createIslands())

  const rig = createProceduralSloop()
  scene.add(rig.root)
  const boatView = createBoatView(rig)

  // Wind cues (particles, arrows, telltales, no-go wedge). Self-parent to the
  // scene or the rig; driven each frame from the sim by the render loop.
  const windViz = createWindViz(scene, rig)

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
    windViz,
    resize(width, height) {
      camera.aspect = width / height
      camera.updateProjectionMatrix()
      renderer.setPixelRatio(pixelRatio())
      renderer.setSize(width, height)
    },
    dispose() {
      // Free the wind layer FIRST: a Points particle system is not an instanceof
      // Mesh, so the traverse sweep below would skip its geometry/material and
      // leak it on every StrictMode remount / context-restore. windViz owns the
      // explicit free.
      windViz.dispose()
      // Free the ocean explicitly too. The traverse below reaches its geometry
      // and its uniform textures, but the reflection pass's render target (its
      // framebuffer and depth attachment) is owned by the reflector and has no
      // Mesh to hang off — leaked, it costs several MB of GPU memory on every
      // StrictMode remount and context-restore rebuild.
      water.dispose()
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
      // Free the prefiltered environment map's render target (its mip chain is
      // a few MB of GPU memory) so a StrictMode remount / context-restore
      // rebuild never leaks it.
      scene.environment = null
      envTarget.dispose()
      renderer.dispose()
    },
  }
}
