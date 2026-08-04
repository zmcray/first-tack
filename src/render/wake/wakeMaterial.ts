import { Color, DoubleSide, ShaderMaterial, UniformsLib, UniformsUtils } from 'three'
import type { IUniform, Texture, Vector3 } from 'three'
import { RENDER_PARAMS } from '../renderParams'
import { OCEAN_WAVE_FUNCTIONS_GLSL, OCEAN_WAVE_UNIFORMS_GLSL } from '../ocean/waveGLSL'
import { FOAM_GRAIN_GLSL } from './foamGLSL'
import { WAKE_ATTRIBUTE } from './wakeRibbon'
import { KELVIN_SPREAD, WAKE_ENVELOPE_MARGIN } from './wakeTrail'

/**
 * The shader that paints a wake onto the strip `wakeRibbon` lays down.
 *
 * Three distinct wave systems live on this one surface, because that is what a
 * real wake is and drawing only one of them is why most CG wakes read as a
 * white smear:
 *
 *   the turbulent core   aerated water torn up by the hull and the keel. Bright,
 *                        opaque, and gone within a few boat lengths — it is
 *                        bubbles, and bubbles surface and burst.
 *   the divergent arms   the feathered cusp lines at the edge of the 19.47deg
 *                        wedge. Made of discrete crests set en echelon, which is
 *                        why the arms look SERRATED rather than like two drawn
 *                        lines. This is the part you read a boat's course from.
 *   the transverse waves the arcs standing across the wedge, spaced at
 *                        2*pi*V^2/g. This is the part you read a boat's SPEED
 *                        from, and it is the one almost always missing.
 *
 * The vertex program evaluates the ocean's own Gerstner sum at the ribbon's rest
 * coordinates — the identical function, from the identical uniform table — so
 * the strip lands on the water rather than through it. The transverse crests are
 * then added as real geometry on top, and only ever upward: a wake that dipped
 * BELOW the surface it is drawn on would z-fight along every trough.
 *
 * Everything spatial in the fragment program is anchored in world metres, so the
 * foam grain does not swim when the strip is rebuilt from scratch each frame.
 */

export interface WakeMaterialInputs {
  /**
   * The ocean material's own wave uniforms, passed BY REFERENCE.
   *
   * Not copies. The ocean re-uploads its table whenever the wind changes, and a
   * wake holding a snapshot would ride a different sea from the one being drawn
   * — the hull would climb a crest the wake had never heard of. Sharing the
   * uniform objects makes that class of drift impossible rather than unlikely.
   */
  readonly waveUniforms: {
    readonly uWaves: IUniform
    readonly uWaveTime: IUniform
    readonly uCellSlope: IUniform
    readonly uCellFloor: IUniform
  }
  readonly foamMap: Texture
  /** Normalized direction from the surface toward the sun. */
  readonly sunDirection: Vector3
}

const vertexShader = /* glsl */ `
${OCEAN_WAVE_UNIFORMS_GLSL}
uniform float uTransverseHeight;
uniform float uFullSpeed;
uniform float uLift;
uniform float uLiftPerMetre;
uniform float uMinHalfWidth;
uniform float uMaxHalfWidth;

attribute vec4 ${WAKE_ATTRIBUTE};

varying vec3 vWorldPos;
varying vec4 vWake;
varying vec3 vSurfaceNormal;
/**
 * (half-width of the envelope here, lateral offset from the track) in METRES.
 *
 * The fragment program needs both in real units, not in the normalised -1..1 the
 * strip is parameterised by. A turbulent core two boat-beams wide is two metres
 * wide whether it is behind the transom or fifty metres astern; expressed as a
 * fraction of a wedge that grows without bound, it would start as a thread and
 * end as a river. Recomputed here from exactly the expression wakeTrail's
 * kelvinHalfWidth uses (its KELVIN_SPREAD is interpolated in below), so the
 * geometry and the shading cannot disagree about where the cusp line runs.
 */
varying vec2 vMetric;

#include <common>
#include <fog_pars_vertex>

${OCEAN_WAVE_FUNCTIONS_GLSL}

void main() {
  vec4 rest = modelMatrix * vec4(position, 1.0);
  float lodDistance = length(rest.xyz - cameraPosition);

  vec3 waveNormal;
  float jacobian;
  float height;
  vec3 displaced = oceanSurface(rest.xz, lodDistance, waveNormal, jacobian, height);

  float side = ${WAKE_ATTRIBUTE}.x;
  float ageS = ${WAKE_ATTRIBUTE}.y;
  float speed = ${WAKE_ATTRIBUTE}.z;
  float phase = ${WAKE_ATTRIBUTE}.w;

  float speedFade = smoothstep(0.18, 1.0, speed / uFullSpeed);

  // Transverse crests, bent aft toward the arms. The bend is what makes them
  // read as the arcs of a wake rather than as rungs of a ladder: a crest of the
  // transverse system meets the cusp line, it does not run past it.
  float arc = phase - side * side * 0.55;
  float crest = max(0.0, cos(arc * 6.2831853));
  // Squared, so the crests are narrow and the troughs broad — the shape of a
  // real short-crested wave, and it also keeps the added height non-negative.
  float transverse = crest * crest * speedFade
    * (1.0 - smoothstep(0.0, 7.0, ageS))
    * (1.0 - smoothstep(0.18, 0.74, abs(side)));

  displaced.y += transverse * uTransverseHeight;
  // Float clear of the ocean it is drawn on. The constant term handles the near
  // field; the per-metre term buys back the depth buffer's quantisation at
  // range, where a fixed 3 cm offset is smaller than one depth step and the
  // strip starts stitching itself into the water.
  displaced.y += uLift + lodDistance * uLiftPerMetre;

  // The Kelvin envelope, in metres. The MESH runs WAKE_ENVELOPE_MARGIN wider
  // than this, so side = +-1 is the rim of the strip and the cusp line — where
  // the arms live — sits comfortably inside it with somewhere to fade out into.
  float halfWidth = clamp(speed * ageS * ${KELVIN_SPREAD.toFixed(7)}, uMinHalfWidth, uMaxHalfWidth);

  vWorldPos = displaced;
  vWake = ${WAKE_ATTRIBUTE};
  vSurfaceNormal = waveNormal;
  vMetric = vec2(halfWidth, side * halfWidth * ${WAKE_ENVELOPE_MARGIN.toFixed(4)});

  vec4 mvPosition = viewMatrix * vec4(displaced, 1.0);
  gl_Position = projectionMatrix * mvPosition;

  #include <fog_vertex>
}
`

const fragmentShader = /* glsl */ `
uniform sampler2D uFoamMap;
uniform vec3 uSunDirection;
uniform vec3 uSunColor;
uniform vec3 uFoamColor;
uniform float uFullSpeed;
uniform float uFoamDecayS;
uniform float uCoreDecay;
uniform float uCoreHalfBeam;
uniform float uArmWidth;
uniform float uHeadFadeM;

varying vec3 vWorldPos;
varying vec4 vWake;
varying vec3 vSurfaceNormal;
varying vec2 vMetric;

#include <common>
#include <fog_pars_fragment>

${FOAM_GRAIN_GLSL}

void main() {
  float side = vWake.x;
  float ageS = vWake.y;
  float speed = vWake.z;
  float phase = vWake.w;
  float absSide = abs(side);
  float halfWidth = vMetric.x;
  /** Distance from the track, in metres. */
  float lateral = abs(vMetric.y);

  // A drifting boat leaves nothing. This is the gate that keeps a wake from
  // hanging behind a hull that has stopped, which is the single most obvious
  // way a wake system gives itself away.
  float speedFade = smoothstep(0.18, 1.0, speed / uFullSpeed);

  // --- Turbulent core -------------------------------------------------------
  // Aerated water dragged out from under the hull and off the keel. Short-lived
  // by a wide margin compared with the wave systems: entrained air rises out of
  // it, so this is the part of a wake that visibly dies while you watch.
  //
  // Its width is the HULL'S, in metres, and it stays that width all the way
  // astern. Expressed as a fraction of the wedge it would be a thread at the
  // transom and a river at fifty metres, which is backwards — the wedge grows
  // because the wave system spreads, while the water the keel churned up simply
  // sits where it was left and slowly widens by diffusion.
  float core = exp(-ageS / max(0.2, uFoamDecayS * uCoreDecay))
    * (1.0 - smoothstep(uCoreHalfBeam, uCoreHalfBeam * 1.8 + 0.07 * ageS, lateral));

  // --- Divergent arms -------------------------------------------------------
  // The cusp line, where the stationary-phase condition piles the divergent
  // waves up against the edge of the wedge. Narrow band, and feathered: the arm
  // is a row of separate short crests set at an angle to the track, not a
  // continuous line. Reading the feather period off the transverse phase ties
  // the two systems to one length scale, which is what they share physically.
  // A fixed physical band inboard of the cusp, again in metres: the divergent
  // crests piling up against the envelope are the same size at any distance
  // astern, so the arm does not thicken as the wedge opens.
  float fromCusp = halfWidth - lateral;
  // The OUTBOARD falloff is deliberately as wide as the arm itself. A narrow one
  // is physically defensible — nothing propagates outside the envelope — but at
  // 20 cm it draws a dead-straight white line across the sea, and a straight
  // line is the one shape water never makes. Real cusps are ragged because the
  // crests piling against the envelope are themselves short-crested.
  float armBand = (1.0 - smoothstep(0.0, uArmWidth, fromCusp))
    * smoothstep(-uArmWidth * 0.75, 0.05, fromCusp);
  float feather = 0.5 + 0.5 * cos((phase * 0.78 + absSide * 2.6) * 6.2831853);
  // Cubed: the feather has to be a row of separate crests with real gaps
  // between them. Linear, the arm is a continuous band with a ripple on it,
  // which is exactly the "two white lines drawn behind a boat" look.
  float arms = armBand * feather * feather * feather * exp(-ageS / uFoamDecayS);

  // --- Transverse waves -----------------------------------------------------
  // The arcs. Only their crests foam, and only in the near field where they are
  // still steep enough to; further astern they survive as geometry (the vertex
  // program keeps displacing them) but stop breaking.
  float arc = phase - side * side * 0.55;
  float tw = max(0.0, cos(arc * 6.2831853));
  float transverse = tw * tw * tw
    * (1.0 - smoothstep(0.22, 0.72, absSide))
    * exp(-ageS / max(0.2, uFoamDecayS * 0.45));

  float mask = clamp(max(core * 1.35, max(arms * 1.25, transverse * 0.95)), 0.0, 1.0) * speedFade;

  // The wedge INTERIOR, separately from the foam on it. Between the arms the
  // water is not foaming, but it is not undisturbed either: it is full of fine
  // bubbles and short chop that scatter light back, so the whole triangle reads
  // a shade paler and flatter than the sea around it. That pale patch is a large
  // part of what makes a wake legible at range — long after every bubble has
  // burst, the disturbed water is still visible — and a wake built only from
  // foam specks loses it entirely.
  float wedge = (1.0 - smoothstep(0.38, 0.76, absSide))
    * exp(-ageS / max(0.2, uFoamDecayS * 0.55)) * speedFade;

  if (mask + wedge <= 0.004) discard;

  // The same grain the sea's own whitecaps use, at a finer world scale: wake
  // foam is being made right now and has not had time to coalesce into the
  // coarse rafts an old whitecap becomes.
  float grain = foamGrain(uFoamMap, vWorldPos.xz, vec2(0.0), 2.6);
  // The dense end stops short of zero: even the whitest part of a wake shows
  // water between the bubble rafts, and driving the cut to 0 turns the core into
  // a solid white carpet with no structure in it at all.
  float cut = mix(1.04, 0.16, pow(mask, 0.55));
  float foam = smoothstep(cut, cut + 0.2, grain);

  // Mottle the disturbed patch with the same grain. Flat, it is a translucent
  // grey plate lying on the sea — the shape is right and the substance is
  // obviously wrong. Modulating it means the pale wedge is made of the same
  // bubbles as the foam sitting on it, only sparser.
  wedge *= 0.35 + 1.05 * grain;

  vec3 L = normalize(uSunDirection);
  float sunLit = 0.45 + 0.55 * max(dot(normalize(vSurfaceNormal), L), 0.0);
  vec3 shade = (uFoamColor * (0.55 + 0.45 * sunLit) + uSunColor * 0.12 * sunLit)
    * (0.62 + 0.55 * grain);

  // Three layers of alpha, not one. Dense foam is opaque; around it the water is
  // AERATED (bubbles too small to resolve, but enough to lighten it); and across
  // the whole wedge it is merely DISTURBED. Without the two soft layers the wake
  // is a constellation of white specks floating on undisturbed water, which is a
  // worse tell than having no wake at all.
  float aerated = mask * mask * 0.26;
  float alpha = clamp(foam * 0.82 + aerated + wedge * 0.07, 0.0, 1.0);

  // Nothing may reach the strip's own boundary. The core is sized in metres and
  // the strip's near end is only a transom-beam wide, so close astern the core
  // is wider than the geometry carrying it — and a mask that is still non-zero
  // at |side| = 1 gets cut off by the edge of the mesh, painting a dead-straight
  // white line along the ribbon's rim. A straight edge is the one thing water
  // never has, and it announces the mesh instantly.
  alpha *= 1.0 - smoothstep(0.88, 1.0, absSide);

  // ...and the same argument applies to the strip's HEAD, which had no fade at
  // all. The newest row sits at the transom with every term at its maximum, so
  // the ribbon began as a full-brightness line straight across the track. Worse,
  // that line only moves when a new row is recorded, so it jumped forward a whole
  // sample interval at a time: a hard edge popping astern of the hull in steps.
  // Fading the first couple of metres in hands the near field to the boat-anchored
  // hull wash, which is already drawing that water, and leaves no edge to see.
  alpha *= smoothstep(0.0, uHeadFadeM, speed * ageS);

  gl_FragColor = vec4(shade, alpha);

  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  #include <fog_fragment>
}
`

export interface WakeMaterialInputsFull extends WakeMaterialInputs {
  /** The transom's half-beam: where the ribbon's envelope starts. Must match
   *  the floor `wakeRibbon` builds the strip with, or the shader's idea of
   *  where the cusp line runs will be inboard of where the geometry put it. */
  readonly minHalfWidthM: number
}

export const createWakeMaterial = (inputs: WakeMaterialInputsFull): ShaderMaterial => {
  const w = RENDER_PARAMS.wake
  return new ShaderMaterial({
    uniforms: {
      ...UniformsUtils.clone(UniformsLib.fog),
      // Shared by reference — see WakeMaterialInputs.
      uWaves: inputs.waveUniforms.uWaves,
      uWaveTime: inputs.waveUniforms.uWaveTime,
      uCellSlope: inputs.waveUniforms.uCellSlope,
      uCellFloor: inputs.waveUniforms.uCellFloor,
      uFoamMap: { value: inputs.foamMap },
      uSunDirection: { value: inputs.sunDirection.clone() },
      uSunColor: { value: new Color(RENDER_PARAMS.water.sunColor) },
      uFoamColor: { value: new Color(RENDER_PARAMS.water.foamColor) },
      uFullSpeed: { value: w.fullSpeedMs },
      uFoamDecayS: { value: w.foamDecayS },
      uCoreDecay: { value: w.coreDecayFraction },
      uCoreHalfBeam: { value: w.coreHalfBeamM },
      uArmWidth: { value: w.armWidthM },
      uHeadFadeM: { value: w.headFadeM },
      uTransverseHeight: { value: w.transverseHeightM },
      uLift: { value: w.liftM },
      uLiftPerMetre: { value: w.liftPerMetre },
      uMinHalfWidth: { value: inputs.minHalfWidthM },
      uMaxHalfWidth: { value: w.maxHalfWidthM },
    },
    vertexShader,
    fragmentShader,
    fog: true,
    transparent: true,
    // The wake writes no depth. It is a film ON the water, and letting it occlude
    // means the hull's own reflection and the spray behind it get clipped by a
    // surface that is not really there.
    depthWrite: false,
    // Seen from below (a camera dipping under a crest) it should still be there
    // rather than vanishing, same argument as the ocean's own DoubleSide.
    side: DoubleSide,
  })
}
