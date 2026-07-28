import {
  HalfFloatType,
  NoToneMapping,
  Vector2,
  WebGLRenderTarget,
} from 'three'
import type { PerspectiveCamera, Scene, WebGLRenderer } from 'three'
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js'
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js'
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js'
import { FXAAPass } from 'three/addons/postprocessing/FXAAPass.js'
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js'
import { RENDER_PARAMS } from '../renderParams'
import { createBlueNoiseTexture } from './cloudNoise'

/**
 * The post chain, and — more importantly — where tone mapping happens.
 *
 * The scene now renders with `NoToneMapping` into a half-float buffer, so every
 * shader downstream sees genuine HDR radiance: the solar disc arrives at ~30,
 * a specular glint at ~5, the shadowed side of a sail at ~0.2. That ordering is
 * the whole point. Bloom applied AFTER tone mapping can only smear pixels that
 * are already clipped to white, which is why so many WebGL scenes have a milky
 * grey glow over everything; bloom applied to HDR picks out the handful of
 * things that are genuinely hot — the sun, its path on the water, the wet
 * edge of a wave — and leaves the rest alone.
 *
 *   scene (HDR, no tone map)
 *     -> RenderPass  [half-float, 4x MSAA]
 *     -> UnrealBloomPass  (HDR threshold)
 *     -> grade  (exposure -> ACES -> filmic split-tone -> vignette -> grain -> sRGB)
 *     -> FXAA   (to screen)
 *
 * MSAA is on the render target rather than a post AA pass because the worst
 * aliasing in this scene is on the rigging: 3 cm wires against a bright sky,
 * which no post filter can reconstruct once they have been point-sampled away.
 * FXAA then cleans up what MSAA structurally cannot — shader aliasing on the
 * water's specular and the sail edges.
 *
 * The grade pass does its own ACES and its own sRGB encode rather than using
 * three's `<tonemapping_fragment>` / `<colorspace_fragment>` chunks, because
 * those are driven by renderer state we have deliberately turned off. Doing it
 * by hand keeps all the display-referred maths in one readable place.
 */

export interface PostFxHandles {
  /** Draw the scene through the chain. Replaces `renderer.render`. */
  render(camera: PerspectiveCamera): void
  setSize(width: number, height: number): void
  dispose(): void
}

const gradeShader = {
  name: 'FilmicGrade',
  uniforms: {
    tDiffuse: { value: null },
    uExposure: { value: 1 },
    uVignette: { value: 0.35 },
    uGrain: { value: 0.012 },
    uSaturation: { value: 1.05 },
    uSplit: { value: 1.0 },
    uLift: { value: 0 },
    uBlueNoise: { value: null },
  },
  vertexShader: /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`,
  fragmentShader: /* glsl */ `
uniform sampler2D tDiffuse;
uniform float uExposure;
uniform float uVignette;
uniform float uGrain;
uniform float uSaturation;
uniform float uSplit;
uniform float uLift;
uniform sampler2D uBlueNoise;
varying vec2 vUv;

/**
 * ACES filmic, RRT+ODT fit (Narkowicz). Same curve three uses, inlined so the
 * grade owns the whole display transform instead of half of it living in
 * renderer state we have switched off.
 */
vec3 acesFilmic(vec3 x) {
  const float a = 2.51;
  const float b = 0.03;
  const float c = 2.43;
  const float d = 0.59;
  const float e = 0.14;
  return clamp((x * (a * x + b)) / (x * (c * x + d) + e), 0.0, 1.0);
}

void main() {
  vec3 hdr = texture2D(tDiffuse, vUv).rgb * uExposure;

  // Split tone BEFORE the curve, in linear light, where it behaves like a
  // lighting decision rather than a Photoshop layer: warm the highlights toward
  // the sun's colour, cool the shadows toward the sea. This is the whole
  // "filmic grade" — a couple of degrees of separation, not a colour cast.
  float lum = dot(hdr, vec3(0.2126, 0.7152, 0.0722));
  float hi = smoothstep(0.35, 3.0, lum);
  float lo = 1.0 - smoothstep(0.0, 0.5, lum);
  // Strength is a uniform because the venue decides it. A high sun over open
  // ocean wants the couple-of-degrees separation this started with; a low
  // sunset over Biscayne Bay wants the highlights genuinely gold and the
  // shadowed troughs genuinely blue-green, because that separation IS what a
  // sunset looks like. Held as a lerp from neutral so uSplit = 0 restores a
  // clean, ungraded frame for A/B.
  hdr *= mix(vec3(1.0), vec3(1.14, 1.015, 0.845), hi * uSplit);
  hdr *= mix(vec3(1.0), vec3(0.93, 0.995, 1.115), lo * uSplit);

  vec3 col = acesFilmic(hdr);

  // A hair of saturation back: ACES desaturates highlights hard, and a
  // golden-hour sea needs its gold to survive the shoulder.
  float g = dot(col, vec3(0.2126, 0.7152, 0.0722));
  col = clamp(mix(vec3(g), col, uSaturation), 0.0, 1.0);

  // Matte lift: the deepest values in a hazy marine frame are never zero,
  // because there is always air between you and them.
  col = col * (1.0 - uLift) + uLift;

  // Vignette. Cosine-fourth falloff, which is what a real lens does, rather
  // than the hard radial ramp that reads as a filter.
  vec2 d = (vUv - 0.5) * vec2(1.0, 0.85);
  float r2 = dot(d, d) * 4.0;
  col *= mix(1.0, 1.0 / (1.0 + r2 * r2 * 1.4), uVignette);

  // Fixed-pattern grain, keyed to screen position only. Deliberately static:
  // animated grain would make every capture of the same preset differ, and the
  // whole visual-review loop depends on two identical frames being identical.
  //
  // Blue noise rather than a sin-hash: on the near-flat gradient of the upper
  // sky a white-noise grain is visible as speckle at the amplitude needed to
  // break banding, and invisible-but-useless below it.
  float n = texelFetch(uBlueNoise, ivec2(gl_FragCoord.xy) & 63, 0).r;
  col += (n - 0.5) * uGrain;

  // Linear -> sRGB. Done here because nothing downstream will do it: the pass
  // materials are ShaderMaterials, which three does not colour-manage.
  col = clamp(col, 0.0, 1.0);
  vec3 srgb = mix(col * 12.92, 1.055 * pow(max(col, 1e-5), vec3(1.0 / 2.4)) - 0.055, step(0.0031308, col));

  // Output dither, in DISPLAY space, which is the only place it can work: the
  // 8-bit quantisation happens here, and a dither applied in linear light (as
  // the grain above is) is worth a different number of codes at every
  // brightness — too much in the shadows, not enough in a pale sky, which is
  // exactly where the banding was visible. Triangular PDF from two decorrelated
  // taps of the same tile, +/-1 LSB peak, mean zero.
  float d1 = texelFetch(uBlueNoise, ivec2(gl_FragCoord.xy) & 63, 0).r;
  float d2 = texelFetch(uBlueNoise, ivec2(gl_FragCoord.yx + 37.0) & 63, 0).r;
  srgb += (d1 - d2) * (1.0 / 255.0);

  gl_FragColor = vec4(srgb, 1.0);
}
`,
}

export const createPostFx = (
  renderer: WebGLRenderer,
  scene: Scene,
  camera: PerspectiveCamera,
): PostFxHandles => {
  const params = RENDER_PARAMS.renderer

  // Tone mapping moves to the end of the chain; the scene pass must stay linear.
  renderer.toneMapping = NoToneMapping
  renderer.toneMappingExposure = 1

  const size = new Vector2()
  renderer.getSize(size)

  const target = new WebGLRenderTarget(
    Math.max(1, Math.floor(size.x * renderer.getPixelRatio())),
    Math.max(1, Math.floor(size.y * renderer.getPixelRatio())),
    { type: HalfFloatType, samples: params.msaaSamples },
  )
  target.texture.name = 'postfx.scene'

  const composer = new EffectComposer(renderer, target)
  composer.setPixelRatio(renderer.getPixelRatio())
  composer.setSize(size.x, size.y)

  const renderPass = new RenderPass(scene, camera)
  composer.addPass(renderPass)

  const bloom = new UnrealBloomPass(
    new Vector2(size.x, size.y),
    params.bloomStrength,
    params.bloomRadius,
    params.bloomThreshold,
  )
  composer.addPass(bloom)

  const grade = new ShaderPass(gradeShader)
  const blueNoise = createBlueNoiseTexture()
  grade.uniforms.uBlueNoise.value = blueNoise
  grade.uniforms.uExposure.value = params.toneMappingExposure
  grade.uniforms.uSplit.value = params.splitTone
  grade.uniforms.uVignette.value = params.vignette
  grade.uniforms.uGrain.value = params.grain
  grade.uniforms.uSaturation.value = params.saturation
  grade.uniforms.uLift.value = params.blackLift
  composer.addPass(grade)

  const fxaa = new FXAAPass()
  composer.addPass(fxaa)

  return {
    render(activeCamera) {
      // The camera object is stable in this app, but re-pointing the pass is a
      // single assignment and makes the composer safe for any caller that swaps
      // cameras (the capture harness parks its own pose on the same object).
      renderPass.camera = activeCamera
      composer.render()
    },
    setSize(width, height) {
      composer.setPixelRatio(renderer.getPixelRatio())
      composer.setSize(width, height)
    },
    dispose() {
      composer.dispose()
      target.dispose()
      blueNoise.dispose()
    },
  }
}
