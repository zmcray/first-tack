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
    /** ACESFilmic exposure. Lifted to 0.84 once the sky recipe below (low rayleigh
     *  + spread Mie haze) stopped clipping near-sun highlights to white: at this
     *  level the warm hazy dome and the gold water sheen sit bright-and-luminous
     *  like the freesail mockup, while the ACES shoulder keeps the sun side gold
     *  rather than blown. Pulled too low and the whole frame fell into a dim dusk. */
    toneMappingExposure: 0.84,
    /** Water.js custom shader cannot receive standard shadows (eng review 6A). */
    shadows: false,
  },

  sky: {
    /** Higher turbidity = hazier, warmer light. 18 lifts the whole sky vault
     *  (including the zenith the foreground water reflects) into the soft hazy
     *  blue-grey glow of the freesail mockup, rather than a deep clear blue over
     *  dark water. */
    /** Hazy, not murky. Turbidity 8 keeps the dome luminous; pushed to ~20 it
     *  over-attenuated into a near-black navy zenith (a cool dusk). This is the
     *  "humid golden evening" haze of the freesail mockup. */
    turbidity: 8,
    /** Low rayleigh keeps the cool-blue scatter from crushing into a dead navy
     *  zenith under the ACES toe. 0.17 trims the last of the blue mid-band (and its
     *  cool reflection in the water) toward the mockup's all-warm gold; the spread
     *  Mie haze still keeps the dome bright, so it warms without going dark. */
    rayleigh: 0.17,
    /** Raised far above the clear-sky 0.005: heavy Mie (aerosol) scatter floods
     *  the dome with warm forward-scattered light, lifting the anti-solar sky into
     *  the luminous golden haze of the freesail mockup. This, not exposure, is what
     *  makes the frame read bright-and-hazy rather than a clear dim dusk. */
    mieCoefficient: 0.045,
    /** Deliberately NOT a tight forward peak: at 0.84 the warm Mie glow hugged the
     *  sun and left the zenith starved/navy. 0.62 spreads the haze across the whole
     *  dome so the upper sky lifts to the mockup's warm medium blue-grey. */
    mieDirectionalG: 0.62,
    /** Low warm sun, ahead and to one side: keeps the golden sky + a glitter
     *  path on the water in frame. The boat is back/side-lit (Beken-of-Cowes
     *  golden-hour look); its near side is carried by the warm hemisphere fill.
     *  Dropped to 7deg for longer, more golden raking light across the water. */
    /** A touch higher than a hard golden-hour sun: at 13deg the zenith fell into
     *  the ACES toe and went dark; 18deg lights the whole dome more evenly into the
     *  bright warm haze of the mockup while still raking the water with warm light. */
    sunElevationDeg: 18,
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

  fog: {
    /** Warm golden horizon haze that blends the plane edge into the sky ...
     *  pushed from sand toward amber-gold so the sun side reads warm, not white. */
    color: 0xf4d79c,
    /** Thicker atmospheric haze toward the freesail mockup ... the soft
     *  luminous look where the water and sky melt together at the horizon comes
     *  from this warm haze, not from raw exposure. Lifted to melt the cool blue
     *  mid-distance band into warm haze, the way the mockup horizon glows. */
    density: 0.00048,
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
    woodSpar: 0xd7c19c,
    /** Coral wind-cue accent: sail telltales (matches the HUD annotations). */
    telltale: 0xea7a86,
    /** The color light takes on passing THROUGH sailcloth. Warmer and slightly
     *  pinker than the cloth itself: Dacron is a resin-filled woven polyester,
     *  and what comes out the far side has been scattered by the weave, so a
     *  backlit sail glows honey rather than staying neutral white. */
    sailGlow: 0xffe6bd,
    /** Crisp dark boot stripe at the waterline. The eye reads this line as
     *  "the boat sits IN the water"; a pale one washes the hull out into the sea. */
    bootDark: 0x1b2a33,
    /** Wet gelcoat just above the waterline — the same hull, darkened and
     *  saturated the way any surface is when it is soaked. */
    wetHull: 0x6f6b60,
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
    /** How much of a light source's energy passes through the cloth and lights
     *  the face we ARE looking at. Real Dacron transmits a lot: hold a sail up
     *  to the sun and you can read the seams through it. Too low and a backlit
     *  sail falls into its own shadow as a grey slab, which is the single most
     *  reliable "this is CG" tell on a sailing render. */
    sailTransmit: 1.15,
    /** Falloff of the transmitted lobe. Low numbers spread the glow over the
     *  whole back-facing hemisphere (waxy); high numbers confine it to a tight
     *  halo around the sun direction. ~3 keeps it broad but still directional. */
    sailTransmitSharpness: 2.6,
    /** Draft depth as a fraction of chord at full power. Real mainsails run
     *  11-15% and headsails a touch flatter; this is the mainsail figure. */
    mainCamber: 0.145,
    jibCamber: 0.115,
    /** Twist (deg) between the foot's chord and the head's on a well-trimmed
     *  sail, and the extra the head opens up by when the sheet is eased right
     *  out. Twist is the strongest single "real sail" cue in a still frame. */
    trimmedTwistDeg: 13,
    easedTwistDeg: 27,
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
