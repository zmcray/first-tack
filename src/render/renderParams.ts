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
    /** ACESFilmic exposure. Golden hour reads warm-bright, not crushed/muddy. */
    toneMappingExposure: 0.92,
    /** Water.js custom shader cannot receive standard shadows (eng review 6A). */
    shadows: false,
  },

  sky: {
    /** Higher turbidity = hazier, warmer light. */
    turbidity: 10,
    /** Lower rayleigh = less blue scatter, so the sky leans warm not steel-blue. */
    rayleigh: 1.3,
    mieCoefficient: 0.005,
    /** Strong forward scatter = a broad warm halo around the low sun. */
    mieDirectionalG: 0.86,
    /** Low warm sun, ahead and to one side: keeps the golden sky + a glitter
     *  path on the water in frame. The boat is back/side-lit (Beken-of-Cowes
     *  golden-hour look); its near side is carried by the warm hemisphere fill. */
    sunElevationDeg: 14,
    sunAzimuthDeg: 128,
    /** Warm directional key light along the sun ray (the rim/glitter source). */
    sunLightIntensity: 3.2,
    /** Strong WARM hemisphere fill (sky tone = warm sailcloth) so the camera-
     *  facing, sun-shadowed side of the boat reads amber, never black. This is
     *  what lets the sun stay a backlight while the boat still glows. */
    hemiIntensity: 1.7,
  },

  water: {
    /** Plane extent. Recentered on the boat each frame so it reads infinite. */
    sizeM: 10000,
    /** Reflection render-target size; clamped low for fill cost (eng review). */
    textureSize: 512,
    distortionScale: 3.0,
    /** Warmer/greener than stock Water.js 0x001e0f; tuned toward graphite-teal. */
    waterColor: 0x223138,
    /** Warm gold sun glint on the water. */
    sunColor: 0xffe1b0,
    /** Normal-map scroll speed (texture-space units/sec equivalent). */
    flowSpeed: 0.7,
  },

  fog: {
    /** Hazy sailcloth horizon that blends the plane edge into the sky. */
    color: 0xd9c8a6,
    density: 0.00016,
  },

  camera: {
    fov: 52,
    near: 0.5,
    far: 20000,
    /** Chase offset in the boat's local frame (m): behind the stern, above.
     *  Far enough back that the ~10 m masthead fits in frame. */
    chaseBackM: 24,
    chaseUpM: 8,
    /** Look at a point mid-rig height so the whole boat centers, not the deck. */
    lookUpM: 3.5,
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
