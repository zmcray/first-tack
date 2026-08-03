import {
  HalfFloatType,
  LinearFilter,
  Matrix4,
  PerspectiveCamera,
  Plane,
  Vector3,
  Vector4,
  WebGLRenderTarget,
} from 'three'
import type { Object3D, Scene, WebGLRenderer } from 'three'

/**
 * Planar reflection of the world in the y=0 water plane.
 *
 * A real second render pass, not a screen-space approximation. Screen-space
 * reflection cannot show what is off-screen, and on open water at a grazing
 * angle almost everything worth reflecting — the sun's half of the sky, the
 * mast, the sails — is off-screen or above the top of the frame. The mirror
 * pass costs a full scene draw but it is the only way the rig actually appears
 * in its own reflection.
 *
 * The interesting part is not the mirror, it is the oblique near plane. Without
 * it the virtual camera happily renders everything BELOW the waterline —
 * antifoul, keel, the submerged half of the islands — and those show up in the
 * reflection as ghosts hanging above the horizon. The projection matrix's third
 * row is rewritten so its near plane IS the water plane, which clips them at no
 * per-object cost and without touching any material.
 */

/** Nudges the clip plane a hair past the surface so the waterline itself does
 *  not z-fight its own reflection into a shimmering seam. */
const CLIP_BIAS = 0.0035

export interface OceanReflector {
  /** The colour attachment the ocean shader samples. */
  readonly texture: WebGLRenderTarget['texture']
  /** World -> projective reflection UV. Uniform on the ocean material. */
  readonly textureMatrix: Matrix4
  /**
   * Render the mirrored view. Call from the water mesh's `onBeforeRender`, so
   * it runs with the real render camera and only when the water is actually
   * being drawn.
   */
  update(renderer: WebGLRenderer, scene: Scene, camera: PerspectiveCamera, water: Object3D): void
  dispose(): void
}

export const createOceanReflector = (size: number): OceanReflector => {
  const renderTarget = new WebGLRenderTarget(size, size, {
    minFilter: LinearFilter,
    magFilter: LinearFilter,
    // Half-float, because the reflected sky near the sun is far brighter than
    // 1.0 before tone mapping and an 8-bit target would clip the glitter path
    // to a flat white smear — the single most CG-looking failure this surface
    // can have.
    type: HalfFloatType,
    depthBuffer: true,
    generateMipmaps: false,
  })
  renderTarget.texture.name = 'ocean.reflection'

  const mirrorCamera = new PerspectiveCamera()
  const textureMatrix = new Matrix4()

  // Scratch, reused every frame; the reflector allocates nothing per frame.
  const cameraPosition = new Vector3()
  const lookAtPosition = new Vector3()
  const target = new Vector3()
  const view = new Vector3()
  const rotationMatrix = new Matrix4()
  const mirrorPlane = new Plane()
  const clipPlane = new Vector4()
  const q = new Vector4()
  const planeNormal = new Vector3(0, 1, 0)
  const planePoint = new Vector3(0, 0, 0)

  let rendering = false

  const update: OceanReflector['update'] = (renderer, scene, camera, water) => {
    // Guard against the mirror pass re-entering itself through the water mesh's
    // own onBeforeRender.
    if (rendering) return

    cameraPosition.setFromMatrixPosition(camera.matrixWorld)
    // Eye below the surface: there is no reflection to compute, and the oblique
    // clip degenerates. Leave the last frame's texture; the shader's Fresnel
    // term is ~0 looking up from underneath anyway.
    if (cameraPosition.y <= 0.02) return

    // Mirror the eye through the plane, then aim it at the mirrored look point.
    // Built from position/lookAt/up rather than by multiplying in a reflection
    // matrix: a reflection matrix has negative determinant and would silently
    // invert every triangle's winding, turning the whole reflected world
    // inside out under backface culling.
    view.subVectors(planePoint, cameraPosition)
    if (view.dot(planeNormal) > 0) return // camera faces away from the plane
    view.reflect(planeNormal).negate().add(planePoint)

    rotationMatrix.extractRotation(camera.matrixWorld)
    lookAtPosition.set(0, 0, -1).applyMatrix4(rotationMatrix).add(cameraPosition)
    target.subVectors(planePoint, lookAtPosition)
    target.reflect(planeNormal).negate().add(planePoint)

    mirrorCamera.position.copy(view)
    mirrorCamera.up.set(0, 1, 0).applyMatrix4(rotationMatrix).reflect(planeNormal).negate()
    mirrorCamera.lookAt(target)
    mirrorCamera.near = camera.near
    mirrorCamera.far = camera.far
    mirrorCamera.updateMatrixWorld()
    mirrorCamera.projectionMatrix.copy(camera.projectionMatrix)

    // World -> clip -> [0,1] UV, sampled projectively in the fragment shader.
    // Built from the UNMODIFIED projection: the oblique rewrite below only
    // touches the depth row, but keeping the UV mapping off it makes that
    // independence explicit rather than incidental.
    textureMatrix.set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1)
    textureMatrix.multiply(mirrorCamera.projectionMatrix)
    textureMatrix.multiply(mirrorCamera.matrixWorldInverse)

    // Oblique near plane == the water plane, in the mirror camera's view space.
    mirrorPlane.setFromNormalAndCoplanarPoint(planeNormal, planePoint)
    mirrorPlane.applyMatrix4(mirrorCamera.matrixWorldInverse)
    clipPlane.set(
      mirrorPlane.normal.x,
      mirrorPlane.normal.y,
      mirrorPlane.normal.z,
      mirrorPlane.constant,
    )

    const p = mirrorCamera.projectionMatrix
    q.x = (Math.sign(clipPlane.x) + p.elements[8]) / p.elements[0]
    q.y = (Math.sign(clipPlane.y) + p.elements[9]) / p.elements[5]
    q.z = -1
    q.w = (1 + p.elements[10]) / p.elements[14]
    clipPlane.multiplyScalar(2 / clipPlane.dot(q))
    p.elements[2] = clipPlane.x
    p.elements[6] = clipPlane.y
    p.elements[10] = clipPlane.z + 1 - CLIP_BIAS
    p.elements[14] = clipPlane.w

    const previousTarget = renderer.getRenderTarget()
    const previousXr = renderer.xr.enabled
    const previousShadowAutoUpdate = renderer.shadowMap.autoUpdate
    const waterWasVisible = water.visible

    rendering = true
    water.visible = false // the sea must not mirror itself
    renderer.xr.enabled = false
    renderer.shadowMap.autoUpdate = false
    renderer.setRenderTarget(renderTarget)
    if (renderer.autoClear === false) renderer.clear()
    renderer.render(scene, mirrorCamera)

    water.visible = waterWasVisible
    renderer.xr.enabled = previousXr
    renderer.shadowMap.autoUpdate = previousShadowAutoUpdate
    renderer.setRenderTarget(previousTarget)
    rendering = false
  }

  return {
    texture: renderTarget.texture,
    textureMatrix,
    update,
    dispose: () => renderTarget.dispose(),
  }
}
