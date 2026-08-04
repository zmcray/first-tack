import {
  AdditiveBlending,
  BufferAttribute,
  BufferGeometry,
  Color,
  DynamicDrawUsage,
  Points,
  ShaderMaterial,
  Sphere,
  UniformsLib,
  UniformsUtils,
  Vector3,
} from 'three'
import { RENDER_PARAMS } from '../renderParams'

/**
 * Droplets: bow spray when the stem drives into a wave, and wind-blown
 * spindrift off breaking crests.
 *
 * One pooled Points system, one draw call, zero per-frame allocation — the same
 * contract `windViz`'s particle cue keeps, and for the same reason: this updates
 * every frame forever, and a system that allocates would hand the GC a sawtooth
 * to chew on at exactly the moments the scene is busiest.
 *
 * The important design decision is that emission is GATED ON THE WAVE FIELD, not
 * on a timer. Spray that puffs at a steady rate reads as a smoke machine bolted
 * to the bow; real spray is bursty and correlated with impacts, so a burst here
 * fires when the hull's forward probe is genuinely submerged below the local
 * surface and the boat is moving fast enough to throw what it displaces. That
 * correlation is most of what makes spray look real — the shape of an individual
 * droplet matters far less than whether it appears at the right instant.
 *
 * Droplets are ballistic once launched: gravity, a little drag, and a downwind
 * push that grows with how long they have been airborne. No collision with the
 * sea (they simply expire), because a droplet that lands is over anyway and
 * probing the surface per droplet per frame would cost more than the whole rest
 * of this layer.
 */

export interface SprayEmitInput {
  /** World position of the stem at the waterline. */
  readonly bowX: number
  readonly bowY: number
  readonly bowZ: number
  /** Unit direction of travel, world XZ. */
  readonly forwardX: number
  readonly forwardZ: number
  /** Speed through the water (m/s). */
  readonly speedMs: number
  /**
   * How far the local sea surface stands ABOVE the hull's bow (m). Positive
   * means the bow is buried; this is the impact signal.
   */
  readonly bowSubmergenceM: number
  /** Heel (rad, + = starboard down): spray leaves the buried leeward bow. */
  readonly heelRad: number
  /** True wind, for spindrift: speed and the unit downwind direction (world XZ). */
  readonly windSpeedMs: number
  readonly downwindX: number
  readonly downwindZ: number
}

export interface SprayHandles {
  readonly points: Points
  /** Integrate the pool and emit from this frame's conditions. */
  update(dt: number, input: SprayEmitInput): void
  /** Live droplets, for tests and for a cheap "is it working" assertion. */
  readonly liveCount: number
  dispose(): void
}

const GRAVITY = 9.81
/** Air drag as a fractional velocity loss per second. Droplets this small are
 *  well past the ballistic regime; without it they arc like cannonballs. */
const DRAG_PER_S = 1.35

/**
 * The hull footprint used to keep spray off the deck, measured aft from the
 * stem. Deliberately a crude tapered box rather than the real hull: this only
 * has to answer "is this droplet over the boat", and a per-droplet query against
 * real geometry would cost more than the whole spray system.
 */
const HULL_LENGTH_M = 7.4
const HULL_HALF_BEAM_M = 1.35
/** Metres of half-beam gained per metre aft of the stem — the bow's entry
 *  angle. Zero width at the stem itself, so spray leaving the bow survives. */
const HULL_ENTRY_TAPER = 0.5
/** Height above the stem waterline that counts as "on deck" rather than
 *  "alongside". Below this a droplet is still out over the water. */
const RAIL_HEIGHT_M = 0.55

const vertexShader = /* glsl */ `
attribute float aLife;
attribute float aSize;

uniform float uSize;

varying float vLife;

#include <common>
#include <fog_pars_vertex>

void main() {
  vLife = aLife;
  vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
  // Size attenuation done here rather than through PointsMaterial so the
  // per-droplet size and the per-droplet fade can both be attributes; a droplet
  // pool with one uniform size reads as a dotted line.
  gl_PointSize = uSize * aSize * 300.0 / max(-mvPosition.z, 0.1);
  gl_Position = projectionMatrix * mvPosition;

  #include <fog_vertex>
}
`

const fragmentShader = /* glsl */ `
uniform vec3 uColor;

varying float vLife;

#include <common>
#include <fog_pars_fragment>

void main() {
  // Round, soft-edged droplet with no texture at all. A radial falloff computed
  // from gl_PointCoord is pixel-identical to a gaussian sprite and costs one
  // dot product, and it keeps this layer honest to the no-binary-assets rule.
  vec2 d = gl_PointCoord - 0.5;
  float r2 = dot(d, d);
  if (r2 > 0.25) discard;
  float shape = 1.0 - smoothstep(0.04, 0.25, r2);

  // No fade IN. A droplet is already torn from the water at the instant it
  // exists, so it appears at full strength and then thins as it breaks up; a
  // symmetric ramp reads as something being switched on. vLife is the remaining
  // lifetime in seconds, so this is the last half-second of it.
  float fade = smoothstep(0.0, 0.55, vLife);

  gl_FragColor = vec4(uColor, shape * fade * 0.85);

  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  #include <fog_fragment>
}
`

export const createSpray = (): SprayHandles => {
  const w = RENDER_PARAMS.wake
  const count = w.sprayCount

  const positions = new Float32Array(count * 3)
  const life = new Float32Array(count)
  const sizes = new Float32Array(count)
  /** CPU-side only: velocity never reaches the GPU, so it is not an attribute. */
  const velocity = new Float32Array(count * 3)

  // Park the whole pool below the world and dead. `aLife` 0 makes the fragment
  // program discard them, so an unemitted pool draws nothing.
  for (let i = 0; i < count; i++) positions[i * 3 + 1] = -1000

  const geometry = new BufferGeometry()
  const posAttr = new BufferAttribute(positions, 3)
  const lifeAttr = new BufferAttribute(life, 1)
  const sizeAttr = new BufferAttribute(sizes, 1)
  posAttr.setUsage(DynamicDrawUsage)
  lifeAttr.setUsage(DynamicDrawUsage)
  geometry.setAttribute('position', posAttr)
  geometry.setAttribute('aLife', lifeAttr)
  geometry.setAttribute('aSize', sizeAttr)
  geometry.boundingSphere = new Sphere(new Vector3(0, 0, 0), 1e6)

  const material = new ShaderMaterial({
    uniforms: {
      ...UniformsUtils.clone(UniformsLib.fog),
      uColor: { value: new Color(RENDER_PARAMS.palette.spindrift) },
      uSize: { value: w.spraySizeM },
    },
    vertexShader,
    fragmentShader,
    fog: true,
    transparent: true,
    depthWrite: false,
    // Additive: droplets are lit water against a darker sea, and dozens overlap
    // in a burst. Alpha-blended they would flatten into one grey patch; added,
    // the dense middle of a burst goes bright the way real spray does.
    blending: AdditiveBlending,
  })

  const points = new Points(geometry, material)
  points.name = 'spray'
  points.frustumCulled = false
  points.renderOrder = 3

  /** Round-robin cursor. A burst overwrites the oldest droplets, which for a
   *  1.5 s lifetime and a 1100-strong pool means it never overwrites a live one
   *  unless the sea is genuinely throwing more spray than the pool can hold. */
  let cursor = 0
  let live = 0
  /** Fractional spindrift droplets carried between frames, so a low emission
   *  rate still emits — truncating every frame would silently emit nothing. */
  let spindriftDebt = 0
  /** The same carry for the continuous bow stream. */
  let streamDebt = 0
  /** Latched so one long burial fires one burst, not one per frame. */
  let impacting = false

  /**
   * Deterministic pseudo-random in [0, 1). A counter-driven sin hash rather than
   * Math.random, and the counter is PER SYSTEM rather than module-scope, so a
   * spray driven through the same sequence of frames always produces the same
   * droplets. The visual-capture harness's whole value is that two runs of the
   * same preset are comparable, and a stochastic emitter would break that for
   * the one layer whose job is to look irregular.
   */
  let hashCounter = 0
  const rand = (): number => {
    hashCounter = (hashCounter + 1) % 1048576
    const s = Math.sin(hashCounter * 12.9898 + 78.233) * 43758.5453
    return s - Math.floor(s)
  }

  const spawn = (
    x: number,
    y: number,
    z: number,
    vx: number,
    vy: number,
    vz: number,
    size: number,
    lifeS: number,
  ): void => {
    const i = cursor
    cursor = (cursor + 1) % count
    if (live < count) live++
    positions[i * 3] = x
    positions[i * 3 + 1] = y
    positions[i * 3 + 2] = z
    velocity[i * 3] = vx
    velocity[i * 3 + 1] = vy
    velocity[i * 3 + 2] = vz
    sizes[i] = size
    life[i] = lifeS
  }

  return {
    points,
    get liveCount() {
      return live
    },
    update(dt, input) {
      const step = Math.min(0.1, Math.max(0, dt))

      // --- Integrate ---------------------------------------------------------
      const drag = Math.max(0, 1 - DRAG_PER_S * step)
      const windPushX = input.downwindX * input.windSpeedMs * w.spindriftDriftScale
      const windPushZ = input.downwindZ * input.windSpeedMs * w.spindriftDriftScale
      // Boat-local axes for the on-deck cull below. Right-hand normal to the
      // direction of travel, same convention the ribbon uses.
      const rightX = -input.forwardZ
      const rightZ = input.forwardX

      let alive = 0
      for (let i = 0; i < count; i++) {
        if (life[i] <= 0) continue
        life[i] -= step

        // --- No water on deck ------------------------------------------------
        // Droplets are thrown from the stem with real upward velocity, and the
        // hull then runs forward underneath them — so a good fraction of every
        // burst came down inboard and sat on the deck as floating grey blobs.
        // Water does land on a real foredeck, but it lands as sheeting film, not
        // as suspended billboarded droplets, and those read as a bug.
        //
        // Kill anything above the rail INSIDE the hull's footprint. The footprint
        // tapers from nothing at the stem so spray leaving the bow (which spawns
        // within a metre of it) is untouched — only droplets that have drifted
        // back over the boat are removed.
        if (life[i] > 0) {
          const dx = positions[i * 3] - input.bowX
          const dz = positions[i * 3 + 2] - input.bowZ
          const aft = -(dx * input.forwardX + dz * input.forwardZ)
          if (aft > 0 && aft < HULL_LENGTH_M) {
            const lateral = Math.abs(dx * rightX + dz * rightZ)
            const halfBeam = Math.min(HULL_HALF_BEAM_M, aft * HULL_ENTRY_TAPER)
            if (lateral < halfBeam && positions[i * 3 + 1] > input.bowY + RAIL_HEIGHT_M) {
              life[i] = 0
            }
          }
        }

        if (life[i] <= 0) {
          life[i] = 0
          // Park it out of frame rather than leaving a stale position: the
          // fragment program discards on life, but a stale coordinate would
          // still be transformed, and a NaN or a huge value there would blow up
          // the whole draw.
          positions[i * 3 + 1] = -1000
          continue
        }
        alive++
        const o = i * 3
        // Airborne water is pushed downwind, and the longer it hangs the more of
        // the wind's velocity it has picked up. First-order approach to the wind
        // speed, which is what a droplet's drag actually does.
        velocity[o] += (windPushX - velocity[o]) * Math.min(1, step * 0.9)
        velocity[o + 2] += (windPushZ - velocity[o + 2]) * Math.min(1, step * 0.9)
        velocity[o + 1] -= GRAVITY * step
        velocity[o] *= drag
        velocity[o + 1] *= drag
        velocity[o + 2] *= drag
        positions[o] += velocity[o] * step
        positions[o + 1] += velocity[o + 1] * step
        positions[o + 2] += velocity[o + 2] * step
      }
      live = alive

      // --- Bow impact --------------------------------------------------------
      // The gate: the stem is genuinely under the local surface AND the boat has
      // enough way on to throw what it is displacing. Latched on the rising edge
      // so one burial produces one burst rather than a burst every frame it
      // stays buried, which is what turns spray into a fog machine.
      const driving = input.speedMs > 0.9
      const buried = input.bowSubmergenceM > w.sprayImpactM && driving
      if (buried && !impacting) {
        impacting = true
        const force = Math.min(
          2.4,
          (input.bowSubmergenceM / w.sprayImpactM) * (input.speedMs / w.fullSpeedMs),
        )
        // Outboard unit vector, to the side the bow is buried. Right-hand normal
        // to the direction of travel: cross((f, 0), +Y) = (-fz, 0, fx), which is
        // starboard — the leeward side under positive heel.
        const rx = -input.forwardZ
        const rz = input.forwardX
        const leeSign = input.heelRad >= 0 ? 1 : -1
        const burst = Math.round(w.sprayBurst * (0.5 + 0.5 * force))
        for (let n = 0; n < burst; n++) {
          // Sheeting, not a fountain: most of a bow impact leaves as a sheet
          // sweeping outboard and aft, with only the torn top of it going up.
          const outward = 0.35 + rand() * 0.9
          const up = 1.6 + rand() * 3.4
          const along = 0.4 + rand() * 1.4
          const spread = (rand() * 2 - 1) * 0.5
          const sign = leeSign * (rand() < 0.82 ? 1 : -1)
          const speed = force * (1.4 + rand() * 1.6)
          spawn(
            input.bowX + rx * sign * (0.2 + rand() * 0.5),
            input.bowY + 0.1 + rand() * 0.25,
            input.bowZ + rz * sign * (0.2 + rand() * 0.5),
            (rx * sign * outward + input.forwardX * along + rx * spread) * speed,
            up * force,
            (rz * sign * outward + input.forwardZ * along + rz * spread) * speed,
            0.55 + rand() * 0.9,
            w.sprayLifeS * (0.6 + rand() * 0.7),
          )
        }
      } else if (!buried) {
        impacting = false
      }

      // --- Continuous bow sheeting ------------------------------------------
      // A bow driving hard is throwing water off the crest it is making the
      // whole time, not only when it slams. Without this the boat is bone dry
      // between impacts and the spray reads as an effect being switched on and
      // off; with it, impacts become peaks on top of a base rather than the only
      // thing that ever happens. Scaled by speed squared for the same reason the
      // bow wave is: what the hull throws goes as V^2, so ghosting along in light
      // air produces essentially none of it.
      const drive = Math.min(1, Math.max(0, input.speedMs / w.fullSpeedMs))
      const wetness = 0.35 + 0.65 * Math.min(1, Math.max(0, input.bowSubmergenceM / w.sprayImpactM))
      if (driving && drive > 0.25) {
        streamDebt += w.sprayStreamRate * drive * drive * wetness * step
        const emit = Math.floor(streamDebt)
        streamDebt -= emit
        const rx = -input.forwardZ
        const rz = input.forwardX
        const leeSign = input.heelRad >= 0 ? 1 : -1
        for (let n = 0; n < emit; n++) {
          const sign = leeSign * (rand() < 0.78 ? 1 : -1)
          const along = 0.2 + rand() * 0.9
          const outward = 0.4 + rand() * 0.8
          const speed = drive * (0.9 + rand() * 1.3)
          spawn(
            input.bowX + rx * sign * (0.15 + rand() * 0.6) - input.forwardX * rand() * 1.2,
            input.bowY + 0.05 + rand() * 0.3,
            input.bowZ + rz * sign * (0.15 + rand() * 0.6) - input.forwardZ * rand() * 1.2,
            (rx * sign * outward + input.forwardX * along) * speed,
            (0.9 + rand() * 1.7) * drive,
            (rz * sign * outward + input.forwardZ * along) * speed,
            0.4 + rand() * 0.7,
            w.sprayLifeS * (0.45 + rand() * 0.55),
          )
        }
      }

      // --- Spindrift ---------------------------------------------------------
      // Blown off breaking crests once the wind is strong enough to tear their
      // tops off. Scattered around the boat rather than tied to any one crest:
      // at this wind the whole visible sea is producing it, and picking
      // individual crests would cost a Jacobian probe per droplet.
      const over = (input.windSpeedMs - w.spindriftWindMs) / Math.max(1, w.spindriftWindMs)
      if (over > 0) {
        spindriftDebt += w.spindriftRate * Math.min(1.5, over) * step
        const emit = Math.floor(spindriftDebt)
        spindriftDebt -= emit
        for (let n = 0; n < emit; n++) {
          // A ring around the boat, biased upwind so the droplets blow THROUGH
          // the frame rather than away from it.
          const radius = 6 + rand() * 34
          const angle = rand() * Math.PI * 2
          const x = input.bowX - input.downwindX * radius * 0.6 + Math.cos(angle) * radius * 0.7
          const z = input.bowZ - input.downwindZ * radius * 0.6 + Math.sin(angle) * radius * 0.7
          const gust = 0.5 + rand() * 0.9
          spawn(
            x,
            0.4 + rand() * 1.1,
            z,
            input.downwindX * input.windSpeedMs * gust,
            0.4 + rand() * 1.2,
            input.downwindZ * input.windSpeedMs * gust,
            0.35 + rand() * 0.5,
            w.sprayLifeS * (1.0 + rand()),
          )
        }
      }

      posAttr.needsUpdate = true
      lifeAttr.needsUpdate = true
      sizeAttr.needsUpdate = true
    },
    dispose() {
      points.removeFromParent()
      geometry.dispose()
      material.dispose()
    },
  }
}
