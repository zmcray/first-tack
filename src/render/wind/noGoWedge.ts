import {
  BufferGeometry,
  CircleGeometry,
  Color,
  DoubleSide,
  Group,
  Line,
  LineBasicMaterial,
  Mesh,
  ShaderMaterial,
  Vector3,
  type Scene,
} from 'three'
import { NO_GO_HALF_ANGLE_RAD } from '../../sim'
import { windFromToThreeYaw } from '../frameAdapter'
import { RENDER_PARAMS } from '../renderParams'
import type { WindCue } from '../windViz'

const HALF_PI = Math.PI / 2

/**
 * No-go wedge: a sector on the water fanning UPWIND from the boat, spanning
 * +/-NO_GO_HALF_ANGLE_RAD around the wind's FROM direction ... the arc of
 * headings the boat cannot sail. The half-angle is sourced from the sim
 * constant (never a literal 40) so the overlay can never disagree with where the
 * physics actually stalls the boat.
 *
 * Presentation is DESIGN.md's restricted-water chart grammar (MCR-511): Chart
 * Magenta, translucent flat fill + thin diagonal hatching (a ShaderMaterial
 * stripes the sector in its local plane ... no textures, so it constructs
 * headlessly) + a crisp outline traced along the two radii and the arc.
 *
 * Two nested nodes keep the two rotations from coupling through Euler order (the
 * same lesson as the boat's yaw/heel split):
 *   group  ... world-anchored: position tracks the boat, rotation.y tracks wind
 *     mesh  ... a CircleGeometry sector laid flat on the water (rotation.x=-pi/2)
 *     line  ... the outline, same local frame and flat rotation
 *
 * CircleGeometry's angle is CCW from +X in its local XY plane. After the flat
 * rotation, the XY point (cos t, sin t) maps to three (cos t, 0, -sin t), so
 * t = pi/2 lands on local -Z; centering the sector at pi/2 puts its bisector on
 * -Z, which windFromToThreeYaw then aims at the wind source.
 */
export const createNoGoWedgeCue = (scene: Scene): WindCue => {
  const P = RENDER_PARAMS.windViz.wedge
  const half = NO_GO_HALF_ANGLE_RAD

  const group = new Group()
  group.name = 'no-go-wedge'
  group.position.y = P.yOffsetM

  const geo = new CircleGeometry(P.radiusM, P.segments, HALF_PI - half, 2 * half)
  // Translucent fill + diagonal hatch, striped on the local-plane coordinate
  // (x+y) so the lines read as pen hatching regardless of camera or wind yaw.
  const mat = new ShaderMaterial({
    transparent: true,
    depthWrite: false, // a translucent overlay must not occlude water/boat/particles
    side: DoubleSide,
    uniforms: {
      uColor: { value: new Color(P.color) },
      uFillOpacity: { value: P.opacity },
      uHatchOpacity: { value: P.hatchOpacity },
      uSpacing: { value: P.hatchSpacingM },
      uLine: { value: P.hatchLineM },
    },
    vertexShader: /* glsl */ `
      varying vec2 vPos;
      void main() {
        vPos = position.xy;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor;
      uniform float uFillOpacity;
      uniform float uHatchOpacity;
      uniform float uSpacing;
      uniform float uLine;
      varying vec2 vPos;
      void main() {
        float d = mod(vPos.x + vPos.y, uSpacing);
        float hatch = step(d, uLine);
        gl_FragColor = vec4(uColor, mix(uFillOpacity, uHatchOpacity, hatch));
      }
    `,
  })
  const mesh = new Mesh(geo, mat)
  mesh.rotation.x = -HALF_PI // lay the fan flat on the water plane
  mesh.renderOrder = 1 // blend after the opaque scene
  group.add(mesh)

  // Crisp outline: center -> arc start -> along the arc -> back to center, in
  // the same local XY frame as the fill sector.
  const outlinePts: Vector3[] = [new Vector3(0, 0, 0)]
  for (let i = 0; i <= P.segments; i++) {
    const t = HALF_PI - half + (i / P.segments) * 2 * half
    outlinePts.push(new Vector3(Math.cos(t) * P.radiusM, Math.sin(t) * P.radiusM, 0))
  }
  outlinePts.push(new Vector3(0, 0, 0))
  const outlineGeo = new BufferGeometry().setFromPoints(outlinePts)
  const outlineMat = new LineBasicMaterial({
    color: P.color,
    transparent: true,
    opacity: P.outlineOpacity,
    depthWrite: false,
  })
  const outline = new Line(outlineGeo, outlineMat)
  outline.name = 'no-go-wedge-outline'
  outline.rotation.x = -HALF_PI
  outline.renderOrder = 2
  group.add(outline)

  scene.add(group)

  return {
    layer: 'wedge',
    setVisible(on) {
      group.visible = on
    },
    update(_dt, _frame, env, boatPos) {
      group.position.x = boatPos.x
      group.position.z = boatPos.z
      group.rotation.y = windFromToThreeYaw(env.windFromRad)
    },
    dispose() {
      geo.dispose()
      mat.dispose()
      outlineGeo.dispose()
      outlineMat.dispose()
    },
  }
}
