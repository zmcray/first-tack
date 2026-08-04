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
    toneMappingExposure: 0.44,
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
    bloomThreshold: 22.0,
    bloomStrength: 0.75,
    bloomRadius: 0.40,
    /** Cosine-fourth lens falloff. Enough to seat the eye in the middle of the
     *  frame; past ~0.5 it stops reading as a lens and starts reading as a filter. */
    vignette: 0.34,
    /** Fixed-pattern grain amplitude. Small enough that it reads as film stock
     *  at 100% and disappears in a thumbnail. */
    grain: 0.011,
    /** Saturation restored after the ACES shoulder, which desaturates highlights
     *  hard — without this the gold goes to cream at exactly the moment it should
     *  be at its most saturated. */
    saturation: 1.34,
    /** Strength of the grade's warm-highlight / cool-shadow split (postFx.ts).
     *  1.0 is the sunset staging this scene is set in: a low sun over Biscayne
     *  Bay puts real gold in the highlights and real blue-green in the shadowed
     *  troughs, and that separation is most of what makes a frame read as
     *  evening rather than as overcast midday. 0 disables the split entirely,
     *  which is the honest A/B for checking the atmosphere on its own. */
    splitTone: 1.0,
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
     *  ~8deg the whole dome collapses into red and the sea goes black.
     *
     *  A Biscayne Bay sunset wants this as low as it will go, and 6.5 was tried:
     *  it put the direct beam's reddening AHEAD of the horizon haze's, which is
     *  the "scene lit orange under a neutral horizon" incoherence
     *  skyDome.test.ts exists to catch, and it also flattened the near-horizon
     *  radiance the sea converges to. 10 degrees is the bottom of the range this
     *  scattering model stays coherent over (9 still tripped both guards by a
     *  fraction of a percent) — evening light, raking across the
     *  bay, without the model falling apart underneath it. */
    sunElevationDeg: 10.0,
    /** Ahead and off one bow, so the glitter path and the warm side of the sky
     *  are both in frame from the chase camera. Compass convention, matching
     *  frameAdapter: 0 = north = three -Z, advancing clockwise.
     *
     *  WSW: a winter evening off Coconut Grove, with the sun going down over the
     *  mainland SOUTH of the city. Deliberately not due west — the downtown and
     *  Brickell towers bear 290-308 from here, and a sun sitting on that bearing
     *  puts them inside the atmosphere's forward-scatter lobe, which blows them
     *  into bright ghosts instead of the silhouettes a sunset skyline should be.
     *  Off-axis the same towers are side-lit and hold their edge. */
    sunAzimuthDeg: 246,
    /** Angular radius of the disc, and it is the REAL one (the sun subtends
     *  0.53deg across). Inflating it was hiding the problem it caused: an
     *  oversized disc has to be dimmed to stay in frame, and a dim sun with a
     *  soft edge is a gaussian dot. At true size the limb can be hard and the
     *  radiance can be absurd, which is what makes it read as hot. */
    sunAngularRadiusDeg: 0.265,
    /** Disc radiance, HDR. Two orders of magnitude above anything else in
     *  frame — that gap is what lets the bloom threshold isolate the sun, and
     *  what makes it clip through the tonemapper instead of shading. */
    sunDiscIntensity: 3200,
    /** Peak radiance of the forward-scatter aureole at the sun's centre. */
    sunAureoleIntensity: 0.55,
    /** 1/e width (deg) of the broad aureole lobe. Real: the halo around a low
     *  sun over water is tens of degrees wide, not a 2deg glow. This is where
     *  the energy cut out of the atmosphere's isotropic Mie term went. */
    sunAureoleWidthDeg: 11,

    /**
     * A high cirrus deck, composited analytically above the cumulus march.
     *
     * A single cumulus slab cannot fill a sky: at 60deg elevation the eye
     * crosses three kilometres of a 900 m deck, at 5deg it crosses forty, so
     * every cloud crowds the horizon and the vault above is bare gradient. One
     * ray-plane intersection and two texture fetches put weather overhead.
     */
    cirrus: {
      altitudeM: 6500,
      /** World size (m) of one repeat, before the streak stretch. */
      scaleM: 22000,
      /** Higher = more sky covered. Threshold on the weather field, so small
       *  changes move a lot of area. */
      coverage: 0.62,
      /** Peak opacity of the deck. Cirrus is ice and thin; past ~0.5 it stops
       *  reading as high cloud and starts reading as a second cumulus layer. */
      opacity: 0.42,
    },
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
    envIntensity: 1.15,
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
      coverage: 0.55,
      /** Density multiplier feeding the extinction. */
      density: 1.15,
      /** How deep the high-frequency octaves cut into the silhouette. This is
       *  the single dial between "cauliflower" and "cotton wool": at 0 a cloud
       *  boundary is one smooth ~100 px ramp with no structure at any scale,
       *  which is exactly what a critic reads as a gaussian blur. */
      erosion: 0.74,
      /** Occlusion of the sky's ambient light inside the cloud, per unit of
       *  (depth below the top x coverage). What makes a cumulus base flat and
       *  dark rather than the same value as its top — the light march cannot
       *  find it, because at an 11deg sun that march is horizontal and the
       *  burial is vertical. */
      interiorOcclusion: 1.4,
      /** Extinction per metre at unit density. At 1/125 m a full-density 300 m
       *  cloud is optically thick enough to have a genuinely dark base while the
       *  edges stay translucent and silvered. */
      extinction: 0.015,
      /** World size (m) of one repeat of the 3D shape volume. Small on purpose:
       *  the shape is only ever seen through the coverage mask, so it can repeat
       *  hard without reading as a tile. */
      shapeScaleM: 9000,
      /** World size (m) of one repeat of the 2D weather map. THIS is the one the
       *  eye can catch repeating, so it is deliberately far larger than the
       *  visible cloud field, and the shader samples it twice at incommensurate
       *  scales on top of that. */
      weatherScaleM: 7000,
      /** View-ray samples through the slab, and light-ray samples per hit. The
       *  cost knob: 40/4 holds 60 fps at 1600x900 while still resolving the
       *  billows, because the sky pass only runs where the sea and boat did not
       *  already fill the depth buffer. */
      steps: 64,
      lightSteps: 4,
      /** Ratio each march step grows over the last. The slab intersection is
       *  ~2.3 km overhead but the full march distance near the horizon, so a
       *  uniform division starves exactly the distant clouds that need
       *  resolution most. At 1.045 over 64 steps the last step is ~17x the
       *  first: the near field gets ~60 m samples instead of ~340 m, which is
       *  what removes the flat-topped columns along the horizon. 1.0 restores a
       *  uniform march for A/B. */
      stepGrowth: 1.045,
      /** First light-ray step (m); the march grows geometrically from here so
       *  near samples decide the edge lighting and far ones only test occlusion. */
      lightStepM: 90,
      /** Cap on how far along the ray to march (m). Near the horizon the slab
       *  intersection runs for hundreds of km; past this the aerial fade has
       *  taken over anyway. */
      maxMarchDistanceM: 22000,
      /** Distance (m) over which cloud contrast dissolves into horizon haze.
       *  This is what puts the far banks 40 km away instead of pasted on. */
      /** Pulled in from 40 km. Two reasons, and the physical one came first: a
       *  cumulus 20 km away is seen through 20 km of haze and should have lost
       *  most of its contrast, but at a 40 km scale it was only ~39% faded and
       *  rendered near-crisp white. It also happens to be where the march is
       *  most grazing and its steps longest, so the residual flat-topped
       *  columns live exactly there — dissolving them into haze is the honest
       *  fix rather than paying for steps to resolve detail the air would have
       *  eaten anyway. */
      aerialFadeM: 14000,
      /** Drift. Direction is the wind's FROM azimuth in the sim's compass
       *  convention (sim default: 0 = from north), so the sky moves with the same
       *  breeze the boat is sailing in. Speed is faster than the surface wind
       *  because it is a cloud-base wind, and because visible motion at 3 km
       *  needs help. */
      driftFromDeg: 0,
      driftSpeedMs: 14,
      /** Cloud ambient: the underside sees the whole horizon ring, the top sees
       *  the zenith. Scales on those two sky samples. */
      ambientLowScale: 0.10,
      /** How far the underside ambient is pulled from the blazing sunward
       *  horizon toward the cool anti-solar one. Mostly cool, because most of
       *  the ring is — but not entirely, or the bases go cold slate under a
       *  golden sky. */
      ambientWarmMix: 0.85,
      ambientHighScale: 0.45,
      /** Solar irradiance reaching the cloud tops, scaling the sun's
       *  transmittance colour. */
      sunlightScale: 3.2,
    },
  },

  /** The displaced Gerstner ocean (src/render/ocean). Everything here is a dial
   *  on a physically-derived surface: the wave spectrum comes from the sim's
   *  wind via a Pierson-Moskowitz fit, and these scale it rather than replace
   *  it, so "more waves" can never produce a sea that could not exist. Tuned by
   *  looking at `npm run shot -- --preset water-grazing,hero`, not by reasoning. */
  water: {
    /** Reflection render-target size (square). The mirror pass is a full extra
     *  scene draw, so this is the single biggest water cost; 1024 keeps the
     *  reflected rig legible without paying for detail the wave distortion
     *  immediately scrambles. */
    textureSize: 1024,

    /** Multiplies the physical Pierson-Moskowitz wave height.
     *
     *  Now BELOW 1, and the reason is the venue. This is Biscayne Bay: a few
     *  metres deep, fetch measured in kilometres, and shut in from the Atlantic
     *  swell by Key Biscayne and the barrier islands. A fully-developed ocean
     *  sea cannot physically exist here — what the bay's famously consistent
     *  sea breeze raises is a short, even wind chop a few tens of centimetres
     *  high, which is exactly why it is one of the best places in the world to
     *  sail. The previous 1.35 was staging an open-ocean swell in a protected
     *  bay, and no amount of shader work fixes a sea state that is wrong for
     *  the place. */
    amplitudeScale: 0.22,
    /** Fraction of the fully-developed peak wavelength the sea peaks at (fetch
     *  limitation). At 1.0 a 17-knot breeze peaks near 70 m and the near field
     *  is a featureless ocean roll; this pulls the peak into the 25-35 m band
     *  where crests have silhouette at sailing range.
     *
     *  Pulled much shorter for the bay. Shallow, fetch-limited water makes SHORT
     *  waves, not small long ones: scaling a swell down in height alone leaves
     *  60 m crests a foot high, which reads as a becalmed ocean rather than as a
     *  bay with a breeze on it. This puts the peak in the 6-10 m band — the
     *  close-spaced chop you actually sail through here. */
    peakWavelengthScale: 0.14,
    /** Total Gerstner steepness (sum of every component's Q*A*k). This is the
     *  self-intersection bound, not a taste knob — at 1.0 crests are exactly
     *  cusped and beyond it the surface folds through itself.
     *
     *  Well down from 0.86: bay chop is rounded and even, not cusped and
     *  breaking. Steepness is also what drives the whitecap mask, so this is the
     *  same dial that stops a protected bay being covered in breaking crests. */
    steepness: 0.48,
    /** Angle (rad) between the wind sea and the long swell. A single wave
     *  direction reads as corduroy; a swell crossing the chop is the cheapest
     *  change that makes a sea look photographed. Kept, but narrowed: inside the
     *  bay the whole surface is driven by one steady breeze, so the crossing
     *  component is a slight fan rather than a separate ocean swell. */
    swellOffsetRad: 0.34,
    /** Extra amplitude on the three longest components — the ocean-scale roll
     *  that a local wind has not had time or fetch to build. Nearly off here:
     *  that roll is precisely what the barrier islands keep OUT of the bay, and
     *  leaving it in was the main thing making protected water heave like the
     *  open Atlantic. */
    swellBoost: 1.15,

    /** Body colour looking straight down through metres of water.
     *  Biscayne Bay is a few metres over turtle grass and marl, not a kilometre
     *  of open Atlantic, so the "deep" end of the ramp is a warm bottle green
     *  rather than an abyssal navy — you can very nearly see the bottom here,
     *  and the water takes its colour from what is under it. */
    deepColor: 0x14352f,
    /** Body colour through a thin, lit crest — the green that appears where a
     *  wave face gets thin enough to see light through. */
    shallowColor: 0x4e9a86,
    /** Subsurface scattering tint. Backlit crests glow this, and it is the term
     *  that makes the surface read as WET rather than as shiny plastic. */
    sssColor: 0x53bb92,
    /** Direct sun scattered back out of the body of the water. Water is not a
     *  Lambertian surface, but the light that refracts in, bounces off the
     *  particulate load and comes back out is diffuse — and it is the ONLY cue
     *  that says where the sun is on a wave face that is not mirroring it. With
     *  this at zero, a crest facing the sun and a crest facing away measured
     *  (60,93,95) against (66,88,96): the sea was ambient-lit no matter how the
     *  sun was staged, and the glitter path read as a decal because it was the
     *  only thing in frame that knew the sun was there. Kept modest — push it
     *  and the sea turns into lit plastic. */
    sunDiffuse: 0.16,

    /** Whitecap foam. Slightly cool and never pure white: blown white foam is
     *  the most reliable tell of CG water. */
    foamColor: 0xe8f0ee,

    /** Diffuse sea bounce onto the boat (sky.ts hemisphere light's ground
     *  colour) — kept lighter and greyer than the shading colours above,
     *  because what reaches a hull is the whole sea's average, glitter path
     *  included, not the colour of one trough. */
    waterColor: 0x5f7f8c,
    /** Warm gold sun glint. Amber-gold so the glitter path reads as sunlight on
     *  water rather than as a white hotspot. Also the key light's colour. */
    sunColor: 0xffd488,

    /** How much of the planar reflection survives the Fresnel weight. */
    reflectionStrength: 0.9,
    /** Reflection UV offset per unit of surface normal. This is what BREAKS the
     *  reflection over the waves; at 0 the mirror pass reads as a smear. */
    distortion: 0.055,
    /** Ceiling on reflected radiance from the (un-tone-mapped, HDR) mirror
     *  pass. The sky near the sun is tens of units bright; unclamped it lands
     *  past the ACES shoulder and the whole sun side of the sea flattens into a
     *  single white shape with no wave structure in it. */
    reflectionClamp: 1.8,
    /** Fraction of the reflection added below the Fresnel weight, standing in
     *  for an ambient sky term. Tiny, and it has to be: the mirror pass is
     *  linear HDR where the near-sun sky runs to tens of units, while the body
     *  colour is a couple of hundredths in linear — at anything above about a
     *  percent this term simply overwrites the sea's own colour with sky and
     *  the whole surface goes pale mint. */
    ambientReflect: 0.012,
    /** Strength of the backlit-crest translucency. */
    sssStrength: 1.35,
    /** Peak radiance of the broad anisotropic sun path. The lobe is
     *  peak-normalised, so this reads directly as "how bright is the brightest
     *  point of the glitter path" before tone mapping. */
    specularStrength: 5.0,
    /** Per-facet sparkle riding on the sun path. Continuous specular reads as
     *  plastic; water flashes. */
    glitterStrength: 11.0,

    /** Jacobian below which the surface counts as folding, i.e. breaking. 1.0
     *  is flat water, 0 is a cusp — so this is "how close to breaking before
     *  foam appears".
     *
     *  MEASURED, not guessed. The realised field never gets near a cusp: with
     *  the steepness budget spread across twenty components pointing in
     *  different directions, the Jacobian bottoms out around 0.52 and its 1st /
     *  5th percentiles sit at 0.66 / 0.75 (see foamCoverage.test.ts, which pins
     *  those numbers). The old 0.10 was therefore BELOW THE FLOOR: the fold mask
     *  evaluated to exactly zero at every point of the sea, every frame, and the
     *  only white left on the water was the top percentile of the foam texture
     *  leaking through the no-foam end of its own dissolve. That is why the sea
     *  read as having whitecap-coloured noise rather than whitecaps.
     *
     *  Set at the 5th percentile so foam starts on the steepest few percent of
     *  the surface and is full-strength below the 1st — real whitecap coverage
     *  at this wind is a few percent, and the texture's dissolve trims it
     *  further. The earlier "whipped meringue" reading came from a foam TEXTURE
     *  of long silky filaments, not from the threshold; the cellular grain that
     *  replaced it can carry a live mask without turning the sea into dessert. */
    foamThreshold: 0.815,
    /** Width of the foam ramp below the threshold. Reaches full foam at 0.65,
     *  just under the field's 1st percentile. */
    foamSoftness: 0.13,
    /** Extra foam spilled down the face of the tallest crests, independent of
     *  folding — the wind-blown streak rather than the break itself. */
    foamCrest: 0.12,

    /** Strength of the sub-geometric ripple normals (below ~2 m wavelength,
     *  which the mesh cannot carry). */
    detailStrength: 0.28,
    /** World tile sizes (m) of the three ripple octaves. Deliberately not
     *  harmonically related, so their repeats never coincide. */
    detailScalesM: [11.3, 3.1, 0.87],
    /** Downwind drift of the ripple octaves, in tile-widths per second. */
    driftSpeed: 0.055,
  },

  /**
   * The boat's disturbance of the water (src/render/wake): Kelvin wake, bow
   * wave, transom wash, waterline froth and spray.
   *
   * These are the numbers that decide whether the hull reads as having MASS.
   * A boat with a correct wake is one you can estimate a speed and a course
   * from without seeing the boat move; a boat without one is a decal sliding
   * over a photograph, which is what this whole module exists to fix.
   *
   * Where a value is physically derived it says so and the dial only scales it
   * — the Kelvin half-angle in particular is a constant of deep-water gravity
   * waves and is not a taste knob, so it lives in `wakeTrail.ts` next to its
   * derivation rather than here.
   */
  wake: {
    /** Seconds of track the wake ribbon remembers. At 3 m/s that is ~120 m of
     *  visible wake, which is about where a real one has spread and dissolved
     *  into the sea state anyway. */
    trailSeconds: 42,
    /** Interval (s) between recorded track samples. 0.16 s is ~0.8 m at hull
     *  speed. Halved from 0.28: the ribbon's head advances one WHOLE interval at
     *  a time, so a coarse interval made the near wake visibly step astern in
     *  chunks. The head fade below hides the edge; a finer interval keeps the
     *  quads themselves from reading as blocks close to the camera, where they
     *  are largest on screen. ~260 rows still span the full trail. */
    sampleIntervalS: 0.16,
    /** Metres astern over which the ribbon fades IN. Its head sits at the
     *  transom with every term maxed, so without this it began as a hard bright
     *  line across the track. Roughly `washAftM`, so the boat-anchored hull wash
     *  is still covering this water as the ribbon takes over. */
    headFadeM: 2.6,
    /** Cross-ribbon vertex columns. The wedge is widest astern, where each
     *  column is metres apart, so this is really "how smoothly do the arms
     *  curve", not "how much detail". */
    lateralSegments: 14,
    /** Hard ceiling (m) on the half-width of the wedge. The Kelvin envelope
     *  grows without bound; the foam in it does not survive that far. */
    maxHalfWidthM: 22,
    /** Speed (m/s) at which the wake is at full strength. Below it everything
     *  fades together — a drifting boat leaves no wake, and a wake that
     *  persists at zero knots is the loudest possible tell. */
    fullSpeedMs: 3.4,
    /** e-folding time (s) of wake foam. Real wake foam from a small keelboat
     *  is gone inside a minute; the turbulent core goes much faster than the
     *  arms, so the core uses a fraction of this.
     *
     *  Cut with the move to Biscayne Bay. Wake foam persistence scales with how
     *  aerated the water already is: an ocean sea full of breaking crests hides
     *  a long-lived trail, but on flat protected bay water a 17 s trail is the
     *  brightest object in the frame and reads as a painted stripe. A daysailer
     *  ghosting along in a sea breeze leaves a trail that closes up behind it. */
    foamDecayS: 7.5,
    /** Fraction of `foamDecayS` the aerated transom core survives for. */
    coreDecayFraction: 0.24,
    /** Half-width (m) of the turbulent core, in REAL metres rather than as a
     *  fraction of the wedge. The water the keel churned up stays where it was
     *  left and only widens slowly; it is the WAVE system that spreads. About a
     *  hull beam, which is what a small keelboat actually drags behind it. */
    coreHalfBeamM: 0.85,
    /** Width (m) of the foaming band inboard of each cusp line. Physical, and
     *  constant all the way astern: the divergent crests piling against the
     *  envelope are the same size at ten metres and at a hundred. */
    armWidthM: 1.35,
    /** Peak height (m) of the transverse (quarter) waves inside the wedge at
     *  full speed. They are drawn only where they rise ABOVE the sea surface,
     *  so the ribbon can never punch through the ocean it sits on. */
    transverseHeightM: 0.16,
    /** Height (m) the ribbon floats above the ocean surface, plus the per-metre
     *  growth that keeps it clear of depth-buffer quantisation at range. */
    liftM: 0.035,
    liftPerMetre: 0.0006,

    /** Bow wave crest height (m) at `fullSpeedMs`. Scales with speed SQUARED
     *  below that — wave-making resistance goes as roughly V^4 and the crest
     *  it throws goes as V^2, so a boat at half speed makes a quarter of the
     *  bow wave, which is why ghosting along in light air looks so different
     *  from driving in a breeze. */
    bowCrestM: 0.42,
    /** How far outboard (m) of the hull side the bow wave crest stands at full
     *  speed, and how far aft of the stem it peaks (fraction of the wash run). */
    bowCrestOutM: 0.85,
    bowCrestPeak: 0.14,
    /** Fraction the leeward bow's wave grows (and the windward's shrinks) per
     *  radian of heel. The buried leeward bow throwing the bigger wave is the
     *  single detail that makes a heeled boat look pressed rather than posed. */
    heelAsymmetry: 1.1,
    /** Outboard extent (m) of the hull wash sheet at full speed: bow wave,
     *  waterline froth and quarter wave all live on this one sheet. */
    washWidthM: 1.7,
    /** How far aft of the transom (m) the sheet runs before handing off to the
     *  world-anchored ribbon. */
    washAftM: 2.6,

    /** Spray droplet pool. One Points system, one draw call, zero per-frame
     *  allocation — the windViz particle contract. */
    sprayCount: 1100,
    /** Droplets released per bow impact burst, and the submergence (m) of the
     *  hull's forward probe below the local surface that counts as an impact. */
    sprayBurst: 55,
    sprayImpactM: 0.12,
    /** Droplets per second thrown continuously off the bow wave at full speed.
     *  Impacts are not the only source: a bow driving hard sheets water off the
     *  crest it is making the whole time, and a system that only fires on
     *  discrete slams leaves the boat bone dry between waves — which reads as an
     *  effect that is switched on and off rather than as water. */
    sprayStreamRate: 46,
    /** Droplet lifetime (s) and world size (m). Short: spray is over fast. */
    sprayLifeS: 1.5,
    spraySizeM: 0.2,
    /** Wind speed (m/s) at which crests start blowing off as spindrift, and
     *  the droplets per second the whole field emits at double that wind. */
    spindriftWindMs: 8.5,
    spindriftRate: 55,
    /** Fraction of the wind speed that blown spray is carried downwind at. */
    spindriftDriftScale: 0.75,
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
    density: 0.00030,
    /** Strength of the tight forward-scatter lobe added around the sun
     *  direction, on top of the broad warm/cool split. This is the "you cannot
     *  see anything into the sun" term. */
    sunGlowStrength: 0.10,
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
    rudderResponsePerSec: 5,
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
