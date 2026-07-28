/**
 * Every render-layer tunable in one place, mirroring src/sim/params.ts.
 * Golden-hour tuning (DESIGN.md "Cat's Paw", north-star-hero.png) iterates
 * HERE; the values recorded after visual QA are the canon. Plain data only,
 * no three import, so it stays trivially importable and the sim stays the
 * sole owner of physics constants.
 *
 * Colors are the DESIGN.md maritime palette as 0xRRGGBB. Angles in degrees
 * at this boundary (converted at use); everything spatial in meters.
 */
export const RENDER_PARAMS = {
  renderer: {
    /** Cap devicePixelRatio: retina past 2x is wasted fill on this content. */
    maxPixelRatio: 2,
    /** Exposure applied at the START of the grade pass, in linear light, before
     *  the ACES curve (render/atmosphere/postFx.ts). It is a photographic stop,
     *  not a brightness slider: the sky's radiance is physical, so this is where
     *  "how much light does the camera let in" is decided, once, for everything. */
    toneMappingExposure: 0.50,
    /** Shadows are BACK ON. The old note here ("Water.js cannot receive standard
     *  shadows") described a constraint of a shader the ocean layer no longer
     *  uses, and it was always the wrong reason to have no shadows at all: the
     *  shadow that matters on a boat is the rig's onto its own deck, hull and
     *  sails, which needs nothing from the sea. The frustum is a few boat lengths
     *  wide and follows the boat, so this costs one small depth pass. */
    shadows: true,
    /** MSAA samples on the HDR scene target. 4x is what keeps 3 cm rigging wire
     *  against a bright sky from breaking into dashes; no post-process AA can
     *  reconstruct a line that was point-sampled away. */
    msaaSamples: 4,
    /** Bloom operates on HDR radiance, so the threshold is in real light units:
     *  1.6 sits above the brightest sail and below the sun disc and the specular
     *  glitter path, which is exactly the set of things that should bloom. */
    bloomThreshold: 10.0,
    bloomStrength: 0.55,
    bloomRadius: 0.85,
    /** Cosine-fourth lens falloff. Enough to seat the eye in the middle of the
     *  frame; past ~0.5 it stops reading as a lens and starts reading as a filter. */
    vignette: 0.34,
    /** Fixed-pattern grain amplitude. Small enough that it reads as film stock
     *  at 100% and disappears in a thumbnail. */
    grain: 0.011,
    /** Saturation restored after the ACES shoulder, which desaturates highlights
     *  hard — without this the gold goes to cream at exactly the moment it should
     *  be at its most saturated. */
    saturation: 1.06,
    /** Matte black lift. There is always air between the eye and the darkest
     *  thing in a marine frame, so nothing should sit at zero. */
    blackLift: 0.012,
  },

  /**
   * Sky, sun and the lights derived from them.
   *
   * The Preetham dials that used to live here (turbidity / rayleigh /
   * mieCoefficient / mieDirectionalG) are gone: the sky is now a real scattering
   * integral whose physical constants live in
   * render/atmosphere/atmosphereModel.ts, where the CPU and the shader read the
   * same numbers. What is left here is the *staging* — where the sun is, how hot
   * it is, and how hard each light pushes.
   */
  sky: {
    /** A true golden-hour sun. Low enough that the light rakes across the water
     *  and the boat is edge-lit (the Beken-of-Cowes look), high enough that the
     *  scattering integral still delivers a lit sky rather than a dusk. Below
     *  ~8deg the whole dome collapses into red and the sea goes black. */
    sunElevationDeg: 11,
    /** Ahead and off one bow, so the glitter path and the warm side of the sky
     *  are both in frame from the chase camera. Compass convention, matching
     *  frameAdapter: 0 = north = three -Z, advancing clockwise. */
    sunAzimuthDeg: 138,
    /** Angular radius of the disc. The real sun is 0.27deg; a touch larger reads
     *  better once bloom has had it, and keeps the disc from aliasing to a dot. */
    sunAngularRadiusDeg: 0.42,
    /** Disc radiance, HDR. Far above anything else in frame — that gap is what
     *  makes the bloom threshold able to isolate the sun, and what makes it feel
     *  hot rather than merely bright. */
    sunDiscIntensity: 260,
    /** The aureole: the tight bloom of forward-scattered light around a low sun
     *  over water, beyond what a 12-step integral can resolve. */
    sunAureoleIntensity: 3.0,
    /** Scales solar transmittance into the key light's colour. The HUE is
     *  physical (it is the surviving fraction of the beam per channel); this is
     *  only how bright that colour is authored. */
    sunlightScale: 1.0,
    /** Strength of the baked sky environment map on every PBR surface
     *  (scene.environmentIntensity). The sky is now physically bright, so the
     *  raw bake floods the boat: this is the one dial that keeps image-based
     *  lighting a fill rather than a floodlight, and it is deliberately here
     *  next to the other light intensities rather than in `boat`, because it is
     *  a property of the sky, not of the hull. */
    envIntensity: 0.85,
    /** Key light. The rim on the mast, the highlight down the leech, the glitter. */
    sunLightIntensity: 5.6,
    /** Hemisphere fill, sky above / sea below. Much lower than the old 2.6: with
     *  a real bounce light and a physically-bright sky env map doing the work,
     *  a heavy hemisphere just flattens everything back into cardboard. */
    hemiIntensity: 2.2,
    /** How bright the zenith reads as the fill's sky colour. */
    skyFillScale: 1.0,
    /** How bright the sea reads as bounce. Water is a dim, slightly cool
     *  reflector at grazing angles — but it is never black. */
    seaBounceScale: 0.55,
    /** Weak up-raking bounce off the water, opposite the sun. Lights the boom's
     *  underside and the foot of the sails, which the key can never reach. */
    bounceIntensity: 1.1,
    /** Shadow ortho half-extent (m). Two boat lengths: enough for the rig and its
     *  shadow, small enough that 2048 texels give ~2 cm resolution. */
    shadowExtentM: 22,
    shadowMapSize: 2048,
    /** normalBias in metres of surface offset; the lever that works on thin
     *  cylinders (shrouds, stanchions) where a depth bias does not. */
    shadowNormalBias: 0.035,
    shadowBias: -0.0004,
    /** Quantize the shadow frustum's origin to this grid (m) so the texel lattice
     *  stays world-locked; tracking the boat continuously makes every shadow edge
     *  crawl by a sub-texel each frame. */
    shadowSnapM: 0.5,

    /**
     * The cloud layer. An empty sky is the single loudest "tech demo" signal a
     * seascape can send, so this is where most of the sky budget goes.
     */
    clouds: {
      /** Cloud base / top (m). A fair-weather cumulus field over water: bases
       *  around 900 m, tops climbing to 3 km. The 2.3 km thickness is what gives
       *  the layer real vertical form instead of a painted ceiling. */
      baseM: 900,
      topM: 3200,
      /** How much of the sky the weather map allows to be cloud. Tuned for
       *  scattered-to-broken: real holes of blue, real solid banks. Solid
       *  overcast kills the sun and with it the entire golden-hour premise. */
      coverage: 0.60,
      /** Density multiplier feeding the extinction. */
      density: 1.4,
      /** Extinction per metre at unit density. At 1/125 m a full-density 300 m
       *  cloud is optically thick enough to have a genuinely dark base while the
       *  edges stay translucent and silvered. */
      extinction: 0.008,
      /** World size (m) of one repeat of the 3D shape volume. Small on purpose:
       *  the shape is only ever seen through the coverage mask, so it can repeat
       *  hard without reading as a tile. */
      shapeScaleM: 5200,
      /** World size (m) of one repeat of the 2D weather map. THIS is the one the
       *  eye can catch repeating, so it is deliberately far larger than the
       *  visible cloud field, and the shader samples it twice at incommensurate
       *  scales on top of that. */
      weatherScaleM: 8000,
      /** View-ray samples through the slab, and light-ray samples per hit. The
       *  cost knob: 40/4 holds 60 fps at 1600x900 while still resolving the
       *  billows, because the sky pass only runs where the sea and boat did not
       *  already fill the depth buffer. */
      steps: 56,
      lightSteps: 4,
      /** First light-ray step (m); the march grows geometrically from here so
       *  near samples decide the edge lighting and far ones only test occlusion. */
      lightStepM: 55,
      /** Cap on how far along the ray to march (m). Near the horizon the slab
       *  intersection runs for hundreds of km; past this the aerial fade has
       *  taken over anyway. */
      maxMarchDistanceM: 45000,
      /** Distance (m) over which cloud contrast dissolves into horizon haze.
       *  This is what puts the far banks 40 km away instead of pasted on. */
      aerialFadeM: 40000,
      /** Drift. Direction is the wind's FROM azimuth in the sim's compass
       *  convention (sim default: 0 = from north), so the sky moves with the same
       *  breeze the boat is sailing in. Speed is faster than the surface wind
       *  because it is a cloud-base wind, and because visible motion at 3 km
       *  needs help. */
      driftFromDeg: 0,
      driftSpeedMs: 14,
      /** Cloud ambient: the underside sees the whole horizon ring, the top sees
       *  the zenith. Scales on those two sky samples. */
      ambientLowScale: 0.12,
      /** How far the underside ambient is pulled from the blazing sunward
       *  horizon toward the cool anti-solar one. Mostly cool, because most of
       *  the ring is — but not entirely, or the bases go cold slate under a
       *  golden sky. */
      ambientWarmMix: 0.85,
      ambientHighScale: 0.55,
      /** Solar irradiance reaching the cloud tops, scaling the sun's
       *  transmittance colour. */
      sunlightScale: 2.4,
    },
  },

  water: {
    /** Plane extent. Recentered on the boat each frame so it reads infinite. */
    sizeM: 10000,
    /** Reflection render-target size. 1024 (up from 512) so the mirrored boat
     *  reads crisp, not pixel-crawly, in the hero shot ... affordable with
     *  shadows off. */
    textureSize: 1024,
    /** Low distortion so the reflection sits STILL and mirror-like instead of
     *  swimming. At 3.0 the scrolling normal map tore the boat's reflection
     *  apart at the waterline; the mockup water is near-glassy. */
    distortionScale: 0.65,
    /** Lighter, desaturated steel-blue toward the freesail mockup's water. The
     *  foreground sees mostly this base color at a steep angle, so it has to be
     *  this light to read as bright water instead of going navy under the ACES
     *  toe. */
    waterColor: 0x8a8478,
    /** Warm gold sun glint on the water ... amber-gold so the glitter path reads
     *  as warm sunlight on the water instead of a white hotspot. Warmed toward
     *  honey so the sheen on the water matches the mockup's golden path. */
    sunColor: 0xffd488,
    /** Normal-map scroll speed (texture-space units/sec equivalent). Slowed so
     *  the ripples drift gently rather than racing the reflection around. */
    flowSpeed: 0.4,
  },

  /**
   * Distance haze. The COLOUR is no longer authored here: it is sampled from the
   * same scattering integral the sky dome runs, separately toward and away from
   * the sun, and interpolated per fragment (render/atmosphere/aerialPerspective.ts).
   * That is what makes the horizon glow on the sun side and go cool astern
   * within one frame — a single fog colour cannot do it, and the flat grey
   * compromise it forces is the classic CG-seascape tell.
   *
   * `color` survives only as the LDR fallback three needs to build its fog
   * uniform; the patched shader never reads it. Density is the real dial.
   */
  fog: {
    color: 0xf4d79c,
    /** How fast distance dissolves into air. Tuned so a 5 km horizon is fully
     *  hazed (dissolving the sea plane's edge into the sky) while a mark 200 m
     *  off is only just softened. */
    density: 0.00042,
    /** Strength of the tight forward-scatter lobe added around the sun
     *  direction, on top of the broad warm/cool split. This is the "you cannot
     *  see anything into the sun" term. */
    sunGlowStrength: 0.55,
    /** Anisotropy of that lobe. High = a tight blowout close to the sun. */
    sunGlowAnisotropy: 0.72,
    /** Haze is a ground-hugging layer, so looking up there is less of it: this
     *  is the per-unit-of-upward-view thinning. Keeps a masthead and an island
     *  summit clearer than their waterlines. */
    upwardThinning: 1.6,
  },

  camera: {
    fov: 52,
    near: 0.5,
    far: 20000,
    /** Chase offset in the boat's local frame (m): astern and above, with a
     *  small windward-quarter slide so the heeled deck still reads. The old
     *  near-profile composition (side -15, back 4.5) framed the mockup hero
     *  shot but lost all sense of course the moment the boat turned; from
     *  astern the bow IS the heading, so steering reads. */
    chaseBackM: 11,
    /** High enough to see over the transom to the horizon past the bow. */
    chaseUpM: 4.6,
    /** Lateral chase offset (- = port/windward quarter, + = starboard): a
     *  touch of quarter so the shot is not dead-flat astern. */
    chaseSideM: -3.5,
    /** Look at a point a little above the deck so the hull + heeled rig both sit
     *  in frame; lowered with the eye line so the shot stays level, not tilted up. */
    lookUpM: 2.7,
    /** Position smoothing toward the chase target, per frame (0..1). */
    posLerp: 0.08,
    /** How fast the chase swings around to sit behind a new heading (0..1).
     *  Raised with the stern chase: the camera must visibly track a turn,
     *  not trail half a circle behind it. */
    headingLerp: 0.07,
    /** Zoom clamps (m from the boat). */
    minDistanceM: 6,
    maxDistanceM: 70,
    /** Scroll zoom sensitivity (m per wheel-delta unit). */
    zoomSensitivity: 0.02,
    /** Lowest the orbit elevation may drop (radians above horizontal). Keeps the
     *  camera at or just above the waterline so dragging down stops near parallel
     *  with the water instead of swinging under the hull. */
    minElevationRad: 0.04,
    /** After this idle with no drag, the orbit eases back to chase (ms). */
    orbitIdleReturnMs: 4000,
    /** Lerp rate while easing a manual orbit back to the chase pose (0..1). */
    orbitReturnLerp: 0.03,
  },

  palette: {
    tar: 0x1c2422,
    sailcloth: 0xf5eddc,
    teak: 0x8f5b33,
    bronze: 0xa98948,
    portRed: 0xd94f46,
    starboardGreen: 0x2fa36b,
    buoyOrange: 0xff6a3d,
    spindrift: 0xeaf4ee,
    /** Warm-white gelcoat topsides ... the classic keelboat hull that catches
     *  the golden key light and reads as a real yacht, not a brown plank. */
    hull: 0xe9e5da,
    /** Crisp dark boot stripe right at the waterline; the line your eye reads
     *  as "this is a boat sitting IN the water," not on it. */
    bootStripe: 0x16222e,
    /** Muted oxblood antifoul below the boot top (mostly underwater). */
    bottomPaint: 0x6f3a37,
    /** Warmer holystoned teak for the side decks and brightwork. */
    deckTeak: 0x9a6736,
    /** Brushed-alloy spar grey for mast, boom, and standing rigging. */
    spar: 0xbcc1c8,
    /** Smoked cabin-window glazing. */
    window: 0x0f1519,
    // --- Classic varnished-wood daysailer (freesail mockup direction) ---
    /** Varnished honey-mahogany topsides ... the glossy warm bright-finished hull
     *  of the mockup. Lightened from a dark 0x814a26 (which read as saturated
     *  orange under the golden-hour grade) toward the lighter honey varnish the
     *  mockup actually shows. */
    mahogany: 0xa5713c,
    /** Cream painted deck, light against the wood hull. */
    creamDeck: 0xddd2bb,
    /** Off-white cabin trunk / coachroof. */
    cabinCream: 0xece6d6,
    /** Cream boot stripe at the waterline (classic on a bright-finished hull). */
    bootCream: 0xe7dfca,
    /** Pale varnished spar for the wood mast + boom. */
    woodSpar: 0xc39a5e,
    /** Coral wind-cue accent: sail telltales (matches the HUD annotations). */
    telltale: 0xea7a86,
  },

  /** Image-based-lighting strength on the boat's PBR materials. The sky is
   *  baked into an environment map (scene.ts); these scale how much each
   *  surface picks it up ... gelcoat is glossy and reflective, canvas is matte. */
  boat: {
    hullEnvIntensity: 1.0,
    sparEnvIntensity: 1.1,
    /** Lowered from 0.7: a high sky-env fill flattened the sails into hard
     *  cardboard-white triangles. Leaning more on the directional sun gives the
     *  canvas real form-shading — a lit windward face fading to a soft shadowed
     *  leeward belly — the way the mockup's curved sails read. */
    sailEnvIntensity: 0.48,
  },

  /** Boat controls (MCR-170). Input *feel* rates only ... the physical rudder
   *  limit stays sim.params.maxRudderRad; these shape how control space
   *  (rudder -1..1, sheets 0..1) moves under the keys. Tune for feel here. */
  controls: {
    /** Natural frequency of the exact critically damped tiller response. A
     *  center-to-hard-over press now loads progressively and releases without
     *  reversing rudder velocity in one rendered frame. */
    rudderResponsePerSec: 6,
    /** Mainsheet / jib trim rate while a trim key is held (units/sec; a full
     *  ease<->hard sweep takes ~1/this seconds). Sheets do NOT auto-center. */
    sheetTrimPerSec: 0.6,
  },

  /** Wind visualization layer (MCR-169). Visual tunables only ... the no-go
   *  wedge's half-angle is deliberately NOT here: it is sourced from the sim's
   *  NO_GO_HALF_ANGLE_RAD so the overlay can never disagree with the physics.
   *  Default-minimal per Mayer's coherence principle: only the wedge is on at
   *  start, the rest are opt-in (HUD toggles). Angles in degrees at this
   *  boundary, spatial in meters, colors 0xRRGGBB. */
  windViz: {
    /** Height (m) the wind arrows anchor at, just above the ~10.5 m masthead. */
    mastheadM: 11,
    particles: {
      /** Drifting motes in the wind field. One pooled Points system, one draw call. */
      count: 700,
      /** Half-extent (m) of the square field, recentered on the boat each frame. */
      fieldRadiusM: 55,
      /** Vertical spread (m) above the water the motes occupy. */
      heightM: 12,
      /** Drift speed as a fraction of true wind speed. */
      speedScale: 1.0,
      /** Point size (m, size-attenuated). */
      sizeM: 0.45,
      /** Faint so they read as moving air, not confetti. */
      opacity: 0.5,
      color: 0xeaf4ee, // spindrift
    },
    arrows: {
      /** True-wind shaft length (m); world-anchored, heading-independent. */
      trueLengthM: 4.2,
      /** Apparent-wind shaft length (m) at unit wind; scales with apparent speed. */
      apparentLengthM: 3.4,
      /** Apparent length grows by this (m) per m/s of apparent speed. */
      apparentLengthPerMs: 0.12,
      headM: 0.95,
      shaftRadiusM: 0.07,
      trueColor: 0x7fb2d9, // steel blue ... the true wind
      apparentColor: 0xea7a86, // coral ... the apparent wind (ties to telltales)
    },
    telltale: {
      /** Maximum diagnostic kick-up under a fully broken boundary layer. */
      luffLiftDeg: 42,
      /** Small living motion while both sides stream cleanly. */
      flyingRippleDeg: 1.6,
      /** Irregular lift modulation when a yarn is disturbed. */
      tumbleDeg: 11,
      tumbleHz: 3.8,
      /** First-order visual response; avoids a binary one-frame snap. */
      responsePerSec: 11,
    },
    wedge: {
      /** Radius (m) of the no-go sector fanning upwind from the boat. */
      radiusM: 50,
      /** Height (m) above the waterline; tiny, to avoid z-fighting with Water. */
      yOffsetM: 0.06,
      /** Radial segments of the sector fan. */
      segments: 48,
      /** Translucent fill (restricted-water chart grammar, DESIGN.md). */
      opacity: 0.16,
      /** Chart Magenta — the no-go zone's one job in the palette (MCR-511). */
      color: 0xc7327a,
      /** Diagonal hatch: stripe repeat distance (m) and stripe width (m). */
      hatchSpacingM: 2.4,
      hatchLineM: 0.22,
      /** Opacity of the hatch stripes (over the translucent fill). */
      hatchOpacity: 0.42,
      /** Crisp sector outline opacity. */
      outlineOpacity: 0.85,
    },
  },
} as const
