import type { Group, Object3D } from 'three'

/**
 * The boat-rig contract. Both the procedural sloop (now) and a future GLTF
 * model (MCR-185) satisfy it, so the renderer animates ONE stable set of
 * handles regardless of where the geometry came from. The GLTF swap stays a
 * drop-in as long as the loaded tree exposes the RIG_NODE_NAMES below and the
 * loader wires them into a BoatRig.
 *
 * Node hierarchy every model must produce:
 *
 *   root (Group)                         renderer sets world position
 *    └─ yaw (Group)                      renderer sets rotation.y (heading)
 *        └─ heel (Group)                 renderer sets rotation.z (heel/roll)
 *            ├─ hull                      (+ deck, keel)
 *            ├─ mast
 *            ├─ mastheadMount             world-space wind/camera attachment reference
 *            ├─ boom (pivot)             renderer sets rotation.y (main sheeted in/out)
 *            │   └─ mainsail
 *            ├─ jib (pivot)              renderer sets rotation.y
 *            └─ rudder (pivot)           renderer sets rotation.y (steering)
 *
 * The transform groups (root/yaw/heel) are nested precisely so heading and
 * heel never couple through Euler order — see frameAdapter.ts for why.
 */

/** The named nodes any boat model must expose somewhere under its root. */
export const RIG_NODE_NAMES = ['hull', 'mast', 'mastheadMount', 'boom', 'jib', 'rudder'] as const

/** The live handles the renderer touches each frame. */
export interface BoatRig {
  /** Outermost group; the renderer sets its world position. */
  root: Group
  /** Child of root; renderer sets rotation.y (heading). */
  yaw: Group
  /** Child of yaw; renderer sets rotation.z (heel/roll). */
  heel: Group
  /** Attachment reference at the masthead for future wind/camera cues. */
  mastheadMount: Object3D
  /** Main boom pivot (descendant of heel); rotation.y swings the main. */
  boom: Object3D
  /** Jib clew pivot (descendant of heel); rotation.y swings the jib. */
  jib: Object3D
  /** Rudder pivot (descendant of heel, at the stern); rotation.y steers. */
  rudder: Object3D
  /**
   * The mainsail / jib canvas meshes. Their camber is baked to local +X; the
   * renderer mirrors scale.x to throw the belly to leeward as the boom changes
   * tack. Optional so a model that bakes its own two-sided camber can omit them
   * (the renderer simply skips the flip).
   */
  mainsail?: Object3D
  jibSail?: Object3D
}

/** Result of checking a loaded tree against the rig contract. */
export interface RigValidation {
  readonly ok: boolean
  readonly missing: string[]
}

/**
 * Validate an arbitrary loaded tree (the future GLTF path) against the rig
 * contract. getObjectByName searches descendants, so each contract name only
 * has to exist SOMEWHERE under root. Returns the missing names so a bad model
 * fails informatively instead of throwing deep in the render loop.
 */
export const validateRig = (root: Object3D): RigValidation => {
  const missing = RIG_NODE_NAMES.filter((name) => root.getObjectByName(name) === undefined)
  return { ok: missing.length === 0, missing }
}
