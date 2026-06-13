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
     *  The boat is kept off-black by the strong warm hemisphere fill below. */
    toneMappingExposure: 0.66,
    /** Water.js custom shader cannot receive standard shadows (eng review 6A). */
    shadows: false,
  },

  sky: {
    /** Higher turbidity = hazier, warmer light. */
    turbidity: 11,
    /** Lower rayleigh = less blue scatter, so the sky leans warm not steel-blue.
     *  Tuned down toward the north-star's peach-at-horizon / blue-above gradient. */
    rayleigh: 0.9,
    mieCoefficient: 0.005,
    /** Strong forward scatter = a broad warm halo around the low sun. */
    mieDirectionalG: 0.86,
    /** Low warm sun, ahead and to one side: keeps the golden sky + a glitter
     *  path on the water in frame. The boat is back/side-lit (Beken-of-Cowes
     *  golden-hour look); its near side is carried by the warm hemisphere fill. */
    sunElevationDeg: 7,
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
    /** Reflection render-target size; clamped low for fill cost (eng review). */
    textureSize: 512,
    distortionScale: 3.0,
    /** Deep saturated blue-teal toward the north-star ocean; richer than the
     *  prior muddy graphite so the water holds color instead of reading grey. */
    waterColor: 0x1b3d4f,
    /** Warm gold sun glint on the water. */
    sunColor: 0xffe1b0,
    /** Normal-map scroll speed (texture-space units/sec equivalent). */
    flowSpeed: 0.7,
  },

  fog: {
    /** Hazy sailcloth horizon that blends the plane edge into the sky. */
    color: 0xd9c8a6,
    /** Thinner than before so mid-water keeps its saturation and only the far
     *  horizon dissolves warm into the sky. */
    density: 0.00011,
  },

  camera: {
    fov: 52,
    near: 0.5,
    far: 20000,
    /** Chase offset in the boat's local frame (m): behind the stern, above, and
     *  off to one side for a 3/4 quarter view that shows the heeled flank and
     *  sail shape (a dead-astern view only ever shows the transom). Far enough
     *  back that the ~10 m masthead fits. */
    chaseBackM: 22,
    chaseUpM: 9,
    /** Lateral chase offset (- = port/windward quarter, + = starboard). The boat
     *  heels to leeward (starboard), so the windward quarter shows the deck. */
    chaseSideM: -10,
    /** Look at a point mid-rig height so the whole boat centers, not the deck. */
    lookUpM: 3,
    /** Position smoothing toward the chase target, per frame (0..1). */
    posLerp: 0.05,
    /** How fast the chase swings around to sit behind a new heading (0..1). */
    headingLerp: 0.035,
    /** Zoom clamps (m from the boat). */
    minDistanceM: 6,
    maxDistanceM: 70,
    /** Scroll zoom sensitivity (m per wheel-delta unit). */
    zoomSensitivity: 0.02,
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
  },
} as const
