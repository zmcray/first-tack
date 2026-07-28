import { Box3, Vector3 } from 'three'
import type { Object3D, PerspectiveCamera } from 'three'
import type { Simulator } from '../sim'
import { headingToThreeYaw, simPositionToThree } from './frameAdapter'
import type { RenderLoop } from './loop'
import type { SceneHandles } from './scene'
import { ALL_WIND_LAYERS, type WindLayer } from './windViz'

/**
 * Deterministic visual-capture harness (dev/CI only).
 *
 * The render layer's quality bar is a *visual* one — "does this read as a real
 * yacht on real water" — which no unit test can assert. This module is the seam
 * that makes that bar reviewable: it lets an external driver
 * (`scripts/shot.mjs`) freeze the rAF loop, wind the world forward by an exact
 * number of exact-size frames, park the camera on a named preset, and render a
 * single reproducible frame to screenshot.
 *
 * Determinism is the whole point. Two captures of the same preset at the same
 * `seconds` must be pixel-comparable, or an iteration loop cannot tell a real
 * improvement from frame-timing noise. So the harness NEVER reads wall time: it
 * drives `loop.step(FIXED_CAPTURE_DT)` exactly `round(seconds / dt)` times.
 *
 * Presets are plain data (no three import at module scope beyond Vector3) and
 * are unit-tested, because a preset that silently ends up inside the hull or
 * below the waterline yields a black frame that reads as a *render* bug.
 */

/**
 * Capture step size. Matches the sim's 60 Hz fixed step so every capture frame
 * lands exactly on a physics step (alpha = 0) — no interpolation remainder, so
 * the same `seconds` always reproduces the same pose.
 */
export const FIXED_CAPTURE_DT = 1 / 60

/**
 * A camera pose expressed in the boat's LOCAL frame (metres), resolved against
 * the live boat pose at capture time. Local rather than world so a preset keeps
 * framing the boat no matter where it has sailed to or which way it is heading.
 *
 * Axes match the render frame: +x starboard, +y up, -z ahead (three's forward).
 */
export interface CapturePreset {
  readonly id: string
  /** What this shot is for — surfaced in the shot manifest for reviewers. */
  readonly intent: string
  /** Eye position in the boat's local frame. */
  readonly eye: readonly [number, number, number]
  /** Look-at target in the boat's local frame. */
  readonly target: readonly [number, number, number]
  /** Vertical FOV (deg). Long lenses compress the sea; wide ones sell scale. */
  readonly fovDeg: number
  /** Seconds of simulated time to wind forward before rendering. */
  readonly seconds: number
  /**
   * Wind-cue layers to force on for this shot. Everything not listed is forced
   * OFF — including the layers that are on by default in play.
   *
   * These overlays (the magenta no-go wedge, telltales, wind arrows) are
   * teaching instruments, not scenery: they are deliberately loud, and they
   * cover a third of the frame. Leaving them on means a critic grading "does
   * this ocean look real" is actually grading a chart annotation. Judge the
   * world with the instruments off; judge the instruments separately.
   */
  readonly layers?: readonly WindLayer[]
}

/**
 * The review set. Each preset exists to expose a specific quality claim, so a
 * critic looking at the sheet can tell whether the ocean, the cloth, the wake
 * and the horizon each hold up — a single hero shot hides all the failures that
 * only appear at a grazing angle or up close.
 */
export const CAPTURE_PRESETS: readonly CapturePreset[] = [
  {
    id: 'helm',
    intent:
      'First-person from the helm: the default player view. Judges cockpit framing, sail shape from below, and horizon line.',
    // Seated at the weather side of the cockpit: eye 0.75 m above the bench
    // top, forward of the transom, not hovering over it. z = 3.6 put the camera
    // a metre astern of the boat looking at the back of its own pushpit.
    // Seated at the weather side of the cockpit, looking FORWARD along the deck
    // to the horizon. The target used to sit below the eye, which aimed the
    // shot at the cockpit sole: the frame filled with coachroof and the horizon
    // — the thing a helmsman actually steers to — was squeezed out of it.
    eye: [0.62, 1.46, 2.15],
    target: [-0.15, 1.30, -20],
    fovDeg: 68,
    seconds: 14,
  },
  {
    id: 'hero',
    intent:
      'Three-quarter chase hero. The marketing frame: hull, rig, heel and wake all legible at once.',
    eye: [-7.5, 4.2, 9.5],
    target: [0, 2.6, -2],
    fovDeg: 48,
    seconds: 16,
  },
  {
    id: 'water-grazing',
    intent:
      'Eye almost on the surface looking to the horizon. The harshest test of ocean displacement, wave silhouette and horizon haze — flat-plane water dies here.',
    eye: [-3.0, 0.55, 6.0],
    target: [-1.0, 0.9, -40],
    fovDeg: 55,
    seconds: 18,
  },
  {
    id: 'wake',
    intent:
      'Looking aft over the transom at the wake and quarter waves. Judges foam, spray and the disturbed-water trail.',
    eye: [0, 3.4, 8.5],
    target: [0, 0.4, 26],
    fovDeg: 58,
    seconds: 20,
  },
  {
    id: 'bow',
    intent:
      'Low and forward of the bow looking aft. Judges bow wave, hull form, waterline wetness and sail curvature against the sky.',
    eye: [3.6, 1.1, -10.5],
    target: [0, 3.0, 1.0],
    fovDeg: 50,
    seconds: 16,
  },
  {
    id: 'sail-detail',
    intent:
      'Close on the mainsail from leeward. Judges cloth texture, panel seams, draft/twist and backlit translucency.',
    // Under the leech from to LEEWARD and low, looking UP into the sail so the
    // sun sits behind the cloth: that is the angle that shows transmission,
    // seams and battens. Framing this one is fiddly because the rig leans a
    // long way to leeward under heel and the presets resolve on yaw only.
    eye: [4.4, 1.9, 4.6],
    target: [1.1, 5.0, 0.5],
    fovDeg: 60,
    seconds: 15,
  },
  {
    id: 'sun-disc',
    intent:
      'Framed on the sun itself. Judges the disc (limb darkening, hardness of the edge), the aureole bridging disc to sky, and whether the bloom stays a lens artefact instead of veiling the whole frame.',
    // Aimed straight down the sun ray. The offset is the world sun direction
    // (renderParams sky azimuth/elevation) rotated into the boat frame at the
    // heading this seeded sim settles on — a boat-local preset cannot follow a
    // world-anchored light any other way.
    // Re-aimed when the venue moved to Biscayne Bay and the sun went west for
    // sunset (azimuth 138 -> 262). Boat-local presets cannot follow a
    // world-anchored light, so every sun-facing preset has to be rotated by the
    // same delta by hand or it frames empty sky -- which is exactly how an
    // earlier round produced a false "the ocean has no sun path" finding.
    eye: [7, 3.0, 5.0],
    target: [28.5, 9.2, 54.6],
    fovDeg: 40,
    seconds: 16,
  },
  {
    id: 'sky-up',
    intent:
      'Masthead-height, tilted up and away from the sun. Judges the cloudscape on its own: form, self-shadowing, depth, and whether the field tiles.',
    eye: [0, 2.2, 2.0],
    target: [-30, 22, -20],
    fovDeg: 75,
    seconds: 12,
  },
  {
    id: 'sky-lit',
    intent:
      'Wide and high on the sun side of the sky. Judges the silvered cloud edges and the warm-top/cool-base shading that a shadowless cloud layer cannot fake.',
    eye: [11, 2.5, 3.0],
    target: [34, 20, -18],
    fovDeg: 75,
    seconds: 12,
  },
  {
    id: 'cockpit',
    intent:
      'Down into the cockpit from just outside it. Judges the interior the helm view sits in: sole, benches, coamings, winches, tiller and the rope on them.',
    eye: [2.4, 2.5, 3.6],
    target: [-0.1, 0.75, 1.2],
    fovDeg: 55,
    seconds: 14,
  },
  {
    id: 'waterline',
    intent:
      'Close on the leeward topsides at the waterline. Judges hull fairness, the sheer and tumblehome, the boot stripe, and the wet band above the water.',
    eye: [5.2, 1.0, 1.4],
    target: [0.6, 0.35, -0.4],
    fovDeg: 42,
    seconds: 16,
  },
  {
    id: 'instruments',
    intent:
      'The teaching overlays ON over the finished world. Judges whether the wind cues still read as chart annotations against the richer scene, rather than fighting it.',
    eye: [-8.0, 5.0, 10.0],
    target: [0, 2.4, -3],
    fovDeg: 50,
    seconds: 16,
    layers: ['wedge', 'telltales', 'arrows', 'particles'],
  },
  {
    id: 'ocean-grazing',
    intent:
      'Ocean only, eye just clear of the crests, boat out of frame. The wave-field test: silhouette against the horizon, crest-to-crest parallax, and whether a wave still reads as a WAVE at two hundred metres. Sits higher than water-grazing on purpose — until the hull floats on the wave field the boat stays pinned at y=0, so a half-metre eye spends half its time inside a crest and grades the underwater path instead of the surface.',
    eye: [-26, 2.4, 4],
    target: [-6, 1.6, -70],
    fovDeg: 55,
    seconds: 22,
  },
  {
    id: 'ocean-sunpath',
    intent:
      'Straight up the sun path from just above the crests. Grades the glitter: a real sun path is a long broken corridor of individual flashes, and the classic CG failures — one round white hotspot, or a flat blown-out half-frame with no wave structure left in it — are only visible from here.',
    // Aimed down the CURRENT sun azimuth, level. These offsets are boat-local,
    // so they cannot follow a world-anchored light on their own: when the
    // atmosphere workstream replaced the sun-direction convention the sun moved
    // in the world and this preset kept pointing where it used to be, showing
    // an empty sea. The resulting "the ocean has no specular sun path" reading
    // was a false alarm — the glitter was there the whole time, off-frame. Kept
    // in lockstep with `sun-disc`'s horizontal direction; if the sun moves
    // again, both move together.
    eye: [7, 2.6, 5.0],
    target: [28.5, 2.2, 54.6],
    fovDeg: 60,
    seconds: 26,
  },
  {
    id: 'ocean-backlit',
    intent:
      'Low and looking INTO the sun, so every crest between the eye and the horizon is lit from behind. Grades subsurface scattering — backlit crests must glow translucent green, which is the single term that makes water read as wet rather than as shiny plastic.',
    // Same sun azimuth as `ocean-sunpath` (see the note there) but lower and
    // wider, so the crests between eye and sun fill more of the frame — that is
    // where the transmission term has to show, if it shows anywhere.
    eye: [4, 1.5, 3.0],
    target: [25.5, 1.1, 52.6],
    fovDeg: 62,
    seconds: 30,
  },
  {
    id: 'wake-aerial',
    intent:
      'High and astern, looking down the track. The only angle that can actually grade a wake: the 19.5deg Kelvin wedge, the feathered arms, the transverse arcs inside them, and whether the trail is left behind in the world when the boat turns or swings around with the bow. From sea level the wave field hides all four.',
    eye: [2, 26, 34],
    target: [0, 0, 2],
    fovDeg: 48,
    seconds: 34,
  },
  {
    id: 'wake-quarter',
    intent:
      'Low off the quarter, close in. Grades the transom wash and the near wake where they hand off to each other — the join between the boat-anchored bow-and-quarter wave sheet and the world-anchored ribbon is the seam most likely to show.',
    eye: [6.5, 2.0, 9.0],
    target: [-1.0, 0.2, 1.5],
    fovDeg: 52,
    seconds: 24,
  },
  {
    id: 'bow-close',
    intent:
      'Tight on the leeward bow from ahead and low. Grades the bow wave alone: whether the crest leaves the stem and diverges, whether it breaks, and whether the buried leeward bow throws more water than the windward one.',
    eye: [5.0, 1.2, -6.0],
    target: [0.4, 0.2, -2.2],
    fovDeg: 46,
    seconds: 20,
  },
  {
    id: 'spray',
    intent:
      'Broadside from to leeward, framed on the bow and the air above it. Grades spray TIMING, which is the only thing that matters about it: droplets must appear when the stem is actually buried in a wave and be gone a second and a half later, not puff at a steady rate like a smoke machine. Deliberately shot at a different simulated instant from the other bow presets so a burst is a separate sample rather than the same one.',
    eye: [9.5, 2.2, -3.0],
    target: [0, 1.4, -3.0],
    fovDeg: 44,
    seconds: 41,
  },

  /*
   * ---------------------------------------------------------------------------
   * Biscayne Bay (render/bay). These five aim at WORLD-anchored scenery through
   * a boat-LOCAL preset, so each offset below is a compass bearing rotated into
   * the boat frame at the heading the seeded sim settles on — a beam reach due
   * east, i.e. three yaw = -pi/2. Under that yaw the mapping is
   *
   *     local x = world z,   local z = -world x
   *
   * which is why "look west at Miami" comes out as a target astern of the boat.
   * The same arithmetic (and the same caveat) as `sun-disc`: if the seed's
   * settled heading ever changes, all five move together.
   * ---------------------------------------------------------------------------
   */
  {
    id: 'bay-skyline',
    intent:
      'West across the bay at the Miami / Brickell skyline. THE shot for this setting, and the one that grades aerial perspective hardest: the towers must read as flat, layered, desaturated silhouettes sitting IN the haze, with downtown paler than Brickell in front of it. If the most distant thing here is the sharpest thing in frame, the layer has failed.',
    eye: [-4, 3.2, 6],
    target: [-141, 17, 382],
    fovDeg: 30,
    seconds: 16,
  },
  {
    id: 'bay-keys',
    intent:
      'East at Key Biscayne and Virginia Key. Grades the opposite failure from the skyline: these are barrier islands and must stay a flat dark green band a few pixels tall with a thread of beach under it. Anything mounded, palm-topped or shelving here is the generic tropical cay this replaced.',
    eye: [3, 3.0, -14],
    target: [67, 10, -409],
    fovDeg: 24,
    seconds: 16,
  },
  {
    id: 'bay-lighthouse',
    intent:
      'Long lens south-east at Cape Florida Lighthouse on the southern tip of Key Biscayne. The single most identifiable landmark in the bay; judges whether a 29 m white needle survives both the haze and the resample, and whether it clears its own treeline.',
    eye: [4, 3.0, 0],
    target: [357, 8, -355],
    fovDeg: 22,
    seconds: 16,
  },
  {
    id: 'bay-stiltsville',
    intent:
      'Long lens south at the stilt houses out on the flats. Judges the one thing that makes them Stiltsville rather than a low island: open water visible UNDER each house. If the pilings merge into a solid skirt at this range the read is gone.',
    eye: [4, 3.0, 0],
    target: [429, 8, -260],
    fovDeg: 22,
    seconds: 16,
  },
  {
    id: 'bay-causeway',
    intent:
      'North at the Rickenbacker Causeway closing the top of the bay. Judges whether the low span reads as a bridge — a horizontal line broken by one shallow arch on piers — rather than as a wall across the horizon.',
    eye: [0, 3.2, 2],
    target: [-486, 12, 119],
    fovDeg: 28,
    seconds: 16,
  },
] as const

export const findPreset = (id: string): CapturePreset | undefined =>
  CAPTURE_PRESETS.find((p) => p.id === id)

/** What `window.__ftCapture` exposes to the Playwright driver. */
export interface CaptureHarness {
  readonly presets: readonly CapturePreset[]
  /**
   * Halt the rAF loop so the harness is the only thing advancing the world.
   * Without this the live loop keeps stepping between our steps and the render,
   * and two captures of the same preset differ by however many frames the
   * machine snuck in — the exact non-determinism this harness exists to remove.
   */
  pause(): void
  /** Hand the world back to rAF (used when driving an interactive session). */
  resume(): void
  /**
   * Wind the world to `seconds` of simulated time, park the camera on the
   * preset, render one frame. Returns the resolved preset id, or throws on an
   * unknown id so the driver fails loudly rather than screenshotting a stale
   * frame that silently shows the previous preset.
   */
  shoot(presetId: string, overrides?: Partial<CapturePreset>): string
}

declare global {
  interface Window {
    __ftCapture?: CaptureHarness
    /** Dev-only geometry probe; see installCaptureHarness. */
    __ftDiag?: () => unknown
    /** Dev-only sea-height sampler the probe reads. */
    __ftSeaHeight: (x: number, z: number) => number
  }
}

/** Reused across captures so the harness allocates nothing per frame. */
const scratchEye = new Vector3()
const scratchTarget = new Vector3()
/** Boat position handed to `draw` so the shadow frustum centres on the boat. */
const scratchBoat = new Vector3()

/**
 * Resolve a boat-local offset to world space given the boat's position and yaw.
 * Yaw-only (heel and pitch are deliberately excluded) so a preset frames the
 * same composition whether or not the boat happens to be rolling at that
 * instant — otherwise every capture would be framed slightly differently and
 * A/B comparison would be worthless.
 */
export const resolveLocalOffset = (
  local: readonly [number, number, number],
  boatPos: { x: number; y: number; z: number },
  yaw: number,
  out: Vector3,
): Vector3 => {
  const [lx, ly, lz] = local
  const cos = Math.cos(yaw)
  const sin = Math.sin(yaw)
  // Standard yaw rotation about +Y for a right-handed, Y-up frame.
  return out.set(
    boatPos.x + lx * cos + lz * sin,
    boatPos.y + ly,
    boatPos.z + lz * cos - lx * sin,
  )
}

export interface InstallCaptureOptions {
  readonly getHandles: () => SceneHandles
  readonly getLoop: () => RenderLoop
  readonly getSim: () => Simulator
}

/**
 * Publish the harness on `window`. Called only from the dev/test build path —
 * `simSurface` guards it behind `import.meta.env.DEV` so a production bundle
 * never hands a stranger a handle on the renderer.
 *
 * Returns a disposer; the surface calls it on teardown so a StrictMode remount
 * can't leave a harness pointing at a disposed scene.
 */
export const installCaptureHarness = (opts: InstallCaptureOptions): (() => void) => {
  const harness: CaptureHarness = {
    presets: CAPTURE_PRESETS,
    pause: () => opts.getLoop().stop(),
    resume: () => opts.getLoop().start(),
    shoot(presetId, overrides) {
      const base = findPreset(presetId)
      if (!base) {
        throw new Error(
          `[capture] unknown preset "${presetId}"; known: ${CAPTURE_PRESETS.map((p) => p.id).join(', ')}`,
        )
      }
      const preset = { ...base, ...overrides }
      const handles = opts.getHandles()
      const loop = opts.getLoop()
      const sim = opts.getSim()

      // Force an explicit, known overlay state — absent `layers`, every cue off.
      // Explicit rather than "leave whatever the HUD last set" so a capture is
      // reproducible no matter what state the session was in.
      const wanted = new Set(preset.layers ?? [])
      for (const layer of ALL_WIND_LAYERS) handles.windViz.setLayer(layer, wanted.has(layer))

      // Wind the world forward deterministically, update-only. The world must
      // be *stepped* rather than teleported — water scroll, wake history and
      // particle drift all accumulate frame over frame — but drawing each of
      // those frames would cost minutes on the software rasteriser the capture
      // driver runs on, and only the final frame is ever seen.
      const frames = Math.max(0, Math.round(preset.seconds / FIXED_CAPTURE_DT))
      for (let i = 0; i < frames; i++) loop.step(FIXED_CAPTURE_DT, false)

      // Park the camera. Done AFTER stepping so the chase rig's own smoothing
      // can't drag our preset pose back toward its chase target.
      const camera = handles.camera as PerspectiveCamera
      // Read the boat pose through the SAME frame adapter the render loop uses.
      // Recomputing the sim→render convention by hand here is exactly the
      // frame-drift bug class this codebase names; there is one converter.
      const [bx, by, bz] = simPositionToThree(sim.state.pos)
      const yaw = headingToThreeYaw(sim.state.heading)
      const boatPos = { x: bx, y: by, z: bz }

      resolveLocalOffset(preset.eye, boatPos, yaw, scratchEye)
      resolveLocalOffset(preset.target, boatPos, yaw, scratchTarget)

      camera.fov = preset.fovDeg
      camera.updateProjectionMatrix()
      camera.position.copy(scratchEye)
      camera.lookAt(scratchTarget)

      // Same draw entry point the live loop uses (SceneHandles.draw), so a
      // capture cannot silently miss the post-processing chain — the scene is
      // rendered HDR and un-tone-mapped, so bypassing the composer would
      // screenshot a raw linear buffer.
      handles.draw(camera, scratchBoat.set(bx, by, bz))
      return preset.id
    },
  }

  // Geometry probe (dev only). Reports where the boat actually sits relative to
  // the water, in world metres, so "the boat looks half underwater" can be
  // diagnosed with numbers instead of by eye.
  window.__ftDiag = () => {
    const handles = opts.getHandles()
    const sim = opts.getSim()
    const [bx, , bz] = simPositionToThree(sim.state.pos)
    const rig = handles.boatView.rig
    handles.scene.updateMatrixWorld(true)

    const lowest: { name: string; colour: string; sizeM: string; vol: number; y: number; x: number; z: number }[] = []
    const v = new Vector3()
    rig.root.traverse((o) => {
      const g = (o as { geometry?: { boundingBox?: unknown; computeBoundingBox?: () => void; boundingBox2?: unknown } }).geometry
      if (!g || typeof g.computeBoundingBox !== 'function') return
      const geo = g as unknown as { boundingBox: { min: Vector3; max: Vector3 } | null; computeBoundingBox: () => void }
      if (!geo.boundingBox) geo.computeBoundingBox()
      if (!geo.boundingBox) return
      v.copy(geo.boundingBox.min).applyMatrix4(o.matrixWorld)
      const mat = (o as unknown as { material?: { color?: { getHexString?: () => string } } }).material
      const size = geo.boundingBox.max.clone().sub(geo.boundingBox.min)
      lowest.push({
        name: o.name || o.type,
        vol: +(size.x * size.y * size.z).toFixed(2),
        colour: mat?.color?.getHexString ? `#${mat.color.getHexString()}` : '?',
        sizeM: `${size.x.toFixed(2)}x${size.y.toFixed(2)}x${size.z.toFixed(2)}`,
        y: +v.y.toFixed(3),
        x: +v.x.toFixed(2),
        z: +v.z.toFixed(2),
      })
    })
    lowest.sort((a, b) => a.y - b.y)

    return {
      seaHeightAtBoat: +window.__ftSeaHeight(bx, bz).toFixed(3),
      rootY: +rig.root.position.y.toFixed(3),
      heelDeg: +((rig.heel.rotation.z * 180) / Math.PI).toFixed(2),
      pitchDeg: +((rig.heel.rotation.x * 180) / Math.PI).toFixed(2),
      simHeelDeg: +((sim.state.heel * 180) / Math.PI).toFixed(2),
      rig: (() => {
        const box = new Box3()
        const named: Record<string, unknown> = {}
        const probe = (label: string, o: Object3D | undefined) => {
          if (!o) return
          box.setFromObject(o)
          named[label] = {
            minY: +box.min.y.toFixed(3),
            maxY: +box.max.y.toFixed(3),
            minX: +box.min.x.toFixed(2),
            maxX: +box.max.x.toFixed(2),
          }
        }
        probe('boom', rig.boom)
        probe('mainsail', rig.mainsail)
        probe('jibSail', rig.jibSail)
        probe('rudder', rig.rudder)
        return named
      })(),
      lowestTenObjects: lowest.slice(0, 6),
      biggestSixObjects: [...lowest].sort((a, b) => b.vol - a.vol).slice(0, 4),
      magenta: lowest.filter((o) => o.colour === '#ff00ff'),
      farthestOutboard: [...lowest]
        .map((o) => ({ ...o, out: +Math.abs(o.x - bx).toFixed(2) }))
        .sort((a, b) => b.out - a.out)
        .slice(0, 8),
    }
  }

  window.__ftCapture = harness
  return () => {
    if (window.__ftCapture === harness) delete window.__ftCapture
  }
}
