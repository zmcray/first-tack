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
    /** ACESFilmic exposure, pulled down so the blinding low sun maps to peach/
     *  gold sunset color instead of a white blowout, and the water deepens.
     *  At 0.66 the sun-glitter path and near-sun sky clipped to ACES-white;
     *  0.54 keeps those highlights in the warm/gold part of the curve so the
     *  sun side reads yellow-gold, not blown out. Boat stays lit via the warm
     *  hemisphere fill + sky env map below. */
    toneMappingExposure: 0.64,
    /** Water.js custom shader cannot receive standard shadows (eng review 6A). */
    shadows: false,
  },

  sky: {
    /** Higher turbidity = hazier, warmer light. 18 lifts the whole sky vault
     *  (including the zenith the foreground water reflects) into the soft hazy
     *  blue-grey glow of the freesail mockup, rather than a deep clear blue over
     *  dark water. */
    turbidity: 18,
    /** Lower rayleigh = less blue scatter, so the sky leans warm not steel-blue.
     *  Tuned down toward the north-star's peach-at-horizon / blue-above gradient;
     *  0.5 pushes the sun side firmly into gold rather than a cool white glare. */
    rayleigh: 0.5,
    mieCoefficient: 0.005,
    /** Strong forward scatter = a broad warm halo around the low sun. */
    mieDirectionalG: 0.86,
    /** Low warm sun, ahead and to one side: keeps the golden sky + a glitter
     *  path on the water in frame. The boat is back/side-lit (Beken-of-Cowes
     *  golden-hour look); its near side is carried by the warm hemisphere fill. */
    sunElevationDeg: 11,
    sunAzimuthDeg: 138,
    /** Warm directional key light along the sun ray (the rim/glitter source). */
    sunLightIntensity: 3.2,
    /** Strong WARM hemisphere fill (sky tone = warm sailcloth). Only lights the
     *  boat meshes (the water + sky are their own shaders), so this is the clean
     *  lever to lift the sloop's sun-shadowed near side toward warm cream without
     *  touching the water/sky grade. */
    hemiIntensity: 2.6,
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
    distortionScale: 0.85,
    /** Lighter, desaturated steel-blue toward the freesail mockup's water. The
     *  foreground sees mostly this base color at a steep angle, so it has to be
     *  this light to read as bright water instead of going navy under the ACES
     *  toe. */
    waterColor: 0x5f8294,
    /** Warm gold sun glint on the water ... amber-gold so the glitter path reads
     *  as warm sunlight on the water instead of a white hotspot. */
    sunColor: 0xffca78,
    /** Normal-map scroll speed (texture-space units/sec equivalent). Slowed so
     *  the ripples drift gently rather than racing the reflection around. */
    flowSpeed: 0.4,
  },

  fog: {
    /** Warm golden horizon haze that blends the plane edge into the sky ...
     *  pushed from sand toward amber-gold so the sun side reads warm, not white. */
    color: 0xe8c182,
    /** Thicker atmospheric haze toward the freesail mockup ... the soft
     *  luminous look where the water and sky melt together at the horizon comes
     *  from this warm haze, not from raw exposure. */
    density: 0.00019,
  },

  camera: {
    fov: 52,
    near: 0.5,
    far: 20000,
    /** Chase offset in the boat's local frame (m): only slightly behind the
     *  beam, well off to the windward side, for the mockup's near-profile view
     *  ... the bow leads, the sails spread across the frame, and the heeled
     *  flank + deck both read. Far enough out that the ~10 m masthead fits. */
    chaseBackM: 7,
    chaseUpM: 5.5,
    /** Lateral chase offset (- = port/windward quarter, + = starboard). The boat
     *  heels to leeward (starboard), so the windward quarter shows the deck.
     *  Pushed well out for the side-on profile composition of the mockup. */
    chaseSideM: -15,
    /** Look at a point mid-rig height so the whole boat centers, not the deck. */
    lookUpM: 3.2,
    /** Position smoothing toward the chase target, per frame (0..1). */
    posLerp: 0.05,
    /** How fast the chase swings around to sit behind a new heading (0..1). */
    headingLerp: 0.035,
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
    /** Rich varnished mahogany topsides ... the glossy warm hull of the mockup. */
    mahogany: 0x814a26,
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
    sailEnvIntensity: 0.7,
  },

  /** Boat controls (MCR-170). Input *feel* rates only ... the physical rudder
   *  limit stays sim.params.maxRudderRad; these shape how fast control space
   *  (rudder -1..1, sheets 0..1) moves under the keys. Framerate-independent:
   *  every rate is per-second, applied as rate * dt. Tune for feel here. */
  controls: {
    /** Rudder slews toward full helm while a steer key is held (units/sec; a
     *  full center->hardover takes ~1/this seconds). */
    rudderSlewPerSec: 2.5,
    /** Rudder eases back toward center when no steer key is held (units/sec).
     *  Slightly slower than the slew so letting go feels like a hand relaxing,
     *  not a snap. The player still counters weather helm by steering. */
    rudderAutoCenterPerSec: 1.8,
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
      /** Kick-up angle (deg) the streamer lifts to when the sail is luffing. The
       *  streamers ride the boom/jib, so they already stream aft along the trimmed
       *  sail; this is the only sim-driven motion the cue adds. */
      luffLiftDeg: 42,
    },
    wedge: {
      /** Radius (m) of the no-go sector fanning upwind from the boat. */
      radiusM: 50,
      /** Height (m) above the waterline; tiny, to avoid z-fighting with Water. */
      yOffsetM: 0.06,
      /** Radial segments of the sector fan. */
      segments: 48,
      /** Translucent warning red. */
      opacity: 0.16,
      color: 0xd94f46, // portRed
    },
  },
} as const
