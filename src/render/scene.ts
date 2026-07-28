import { Mesh, PCFSoftShadowMap, PMREMGenerator, Scene, Texture, WebGLRenderer } from 'three'
import type { Material, PerspectiveCamera, ShaderMaterial, Vector3 } from 'three'
import { createPostFx, type PostFxHandles } from './atmosphere/postFx'
import { createBoatView, type BoatView } from './boat/boatView'
import { createProceduralSloop } from './boat/proceduralSloop'
import { CameraRig, createPerspectiveCamera } from './cameraRig'
import { createBuoys } from './buoys'
import { createBay } from './bay'
import { RENDER_PARAMS } from './renderParams'
import { createOcean, type OceanHandles } from './ocean'
import { createFog, createSky, type SkyHandles } from './sky'
import { createWake, type WakeHandles } from './wake'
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
  /** Wake, bow wave, transom wash and spray. Driven from the loop's update pass. */
  readonly wake: WakeHandles
  readonly windViz: WindVizHandles
  /** Sky, lights and haze. The loop calls `update` in its update pass. */
  readonly sky: SkyHandles
  /**
   * Draw one frame. Goes through the post-processing composer, NOT
   * `renderer.render` — the scene renders HDR with tone mapping switched off, so
   * anything that bypassed this would show a raw, unmapped, un-graded image.
   * Every draw in the app (live loop and capture harness alike) comes here.
   */
  draw(camera: PerspectiveCamera, focus?: Vector3): void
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
  // `antialias` is deliberately off: the scene never draws to the default
  // framebuffer, so its multisampling would be dead cost. AA comes from the
  // composer's MSAA render target plus a final FXAA pass (atmosphere/postFx.ts).
  const renderer = new WebGLRenderer({ canvas, antialias: false })
  // Tone mapping is NOT set here. The scene renders linear HDR into a half-float
  // buffer and is tone mapped once, at the end of the post chain, so bloom sees
  // real radiance instead of already-clipped white. createPostFx owns that state.
  renderer.shadowMap.enabled = RENDER_PARAMS.renderer.shadows
  renderer.shadowMap.type = PCFSoftShadowMap
  renderer.setPixelRatio(pixelRatio())
  renderer.setSize(canvas.clientWidth || window.innerWidth, canvas.clientHeight || window.innerHeight)

  const scene = new Scene()
  scene.fog = createFog()

  // FIRST: createSky patches three's fog shader chunks for directional aerial
  // perspective, and a material that compiles before that patch keeps the stock
  // flat fog. Everything else in this function builds materials.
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
  // The bake is HDR now (the sky's sunward horizon runs past 10), so at full
  // strength it floods every PBR surface and the boat goes to flat white. This
  // is the single dial that keeps IBL a fill light rather than a floodlight.
  scene.environmentIntensity = RENDER_PARAMS.sky.envIntensity
  pmrem.dispose()

  // moves sky.sky out of skyBakeScene. sunTarget must be in the graph or the
  // directional lights have nothing to aim at.
  scene.add(sky.sky, sky.sunLight, sky.sunTarget, sky.hemiLight, sky.bounceLight)

  const water = createOcean(sky.sun)
  scene.add(water.mesh)

  // The boat's disturbance of that water. Built from the ocean rather than
  // beside it: it shares the wave table, the foam tile and the sun direction by
  // reference, so it can never end up drawing a wake for a different sea.
  const wake = createWake({ ocean: water })
  scene.add(wake.group)

  scene.add(createBuoys())
  // The land: Biscayne Bay's own shores, two to three kilometres out on every
  // bearing. Built AFTER createSky() because its materials must compile against
  // the patched aerial-perspective fog chunks (see render/bay/materials.ts).
  scene.add(createBay())

  const rig = createProceduralSloop()
  scene.add(rig.root)
  const boatView = createBoatView(rig)

  // The boat is the only shadow participant. Its own rig casting onto its own
  // deck, hull and sails is the entire win — the sea is a flat plane that gains
  // nothing from receiving a shadow, and the bay's shores are kilometres outside
  // the tight frustum, so including either would only widen the frustum and blur
  // the one shadow worth having.
  if (RENDER_PARAMS.renderer.shadows) {
    rig.root.traverse((obj) => {
      if (obj instanceof Mesh) {
        obj.castShadow = true
        obj.receiveShadow = true
      }
    })
  }

  // Wind cues (particles, arrows, telltales, no-go wedge). Self-parent to the
  // scene or the rig; driven each frame from the sim by the render loop.
  const windViz = createWindViz(scene, rig)

  const aspect = (canvas.clientWidth || window.innerWidth) / (canvas.clientHeight || window.innerHeight)
  const camera = createPerspectiveCamera(aspect)
  const cameraRig = new CameraRig(initialBoatPos, initialYaw)

  // Built last: RenderPass captures the finished scene graph, and createPostFx
  // takes ownership of the renderer's tone-mapping state.
  const post: PostFxHandles = createPostFx(renderer, scene, camera)

  return {
    renderer,
    scene,
    camera,
    cameraRig,
    boatView,
    water,
    wake,
    windViz,
    sky,
    draw(activeCamera, focus) {
      // Re-centre the shadow frustum before drawing, not during the update pass:
      // it is a property of where the camera is looking, and a capture that
      // stepped the world without drawing must still get it right.
      sky.setFocus(focus ?? activeCamera.position)
      post.render(activeCamera)
    },
    resize(width, height) {
      camera.aspect = width / height
      camera.updateProjectionMatrix()
      renderer.setPixelRatio(pixelRatio())
      renderer.setSize(width, height)
      post.setSize(width, height)
    },
    dispose() {
      // Free the wind layer FIRST: a Points particle system is not an instanceof
      // Mesh, so the traverse sweep below would skip its geometry/material and
      // leak it on every StrictMode remount / context-restore. windViz owns the
      // explicit free.
      windViz.dispose()
      // Same argument for the wake: its spray is a Points system, and its ribbon
      // and hull-wash materials hold the ocean's foam texture by reference — the
      // traverse below would free the meshes but the Points would leak.
      wake.dispose()
      // Free the ocean explicitly too. The traverse below reaches its geometry
      // and its uniform textures, but the reflection pass's render target (its
      // framebuffer and depth attachment) is owned by the reflector and has no
      // Mesh to hang off — leaked, it costs several MB of GPU memory on every
      // StrictMode remount and context-restore rebuild.
      water.dispose()
      // Same story for the composer's half-float targets and bloom mip chain,
      // and for the sky's 3D noise volume: several MB apiece, none of it
      // reachable as a Mesh.
      post.dispose()
      sky.dispose()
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
