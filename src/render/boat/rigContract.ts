import type { Group, Object3D } from 'three'
import type { SailHandle } from './sailShape'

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
 *        └─ heel (Group)                 renderer sets rotation.x (pitch) + rotation.z (heel/roll)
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

export type TelltaleSail = 'main' | 'jib'
export type TelltaleSide = 'port' | 'starboard'

export interface TelltaleMetadata {
  readonly sail: TelltaleSail
  readonly side: TelltaleSide
  readonly phase: number
}

export const readTelltaleMetadata = (object: Object3D): TelltaleMetadata | null => {
  if (object.name !== 'telltale') return null
  const sail = object.userData['sail']
  const side = object.userData['side']
  const phase = object.userData['phase']
  if ((sail !== 'main' && sail !== 'jib') || (side !== 'port' && side !== 'starboard')) return null
  return { sail, side, phase: Number(phase) || 0 }
}

/** The live handles the renderer touches each frame. */
export interface BoatRig {
  /** Outermost group; the renderer sets its world position. */
  root: Group
  /** Child of root; renderer sets rotation.y (heading). */
  yaw: Group
  /** Child of yaw; renderer sets rotation.x (sea pitch) and rotation.z (heel/roll). */
  heel: Group
  /** Attachment reference at the masthead for future wind/camera cues. */
  mastheadMount: Object3D
  /** Main boom pivot (descendant of heel); rotation.y swings the main. */
  boom: Object3D
  /** Jib clew pivot (descendant of heel); rotation.y swings the jib. */
  jib: Object3D
  /** Rudder pivot (descendant of heel, at the stern); rotation.y steers. */
  rudder: Object3D
  /** The mainsail / jib canvas meshes. */
  mainsail?: Object3D
  jibSail?: Object3D
  /**
   * Live sail-shape handles. When present the renderer drives camber, draft
   * position, twist and flutter through them, and the cloth deforms on the GPU
   * from the sail's own parametric surface — the only way to get real twist,
   * which no rigid mesh can express.
   *
   * Optional because the contract must still admit a model that cannot reshape
   * its cloth (an imported GLTF with baked sails); such a rig falls back to the
   * legacy camber-twin path below.
   */
  sails?: {
    readonly main: SailHandle
    readonly jib: SailHandle
  }
  /**
   * Legacy port-belly twins (camber baked to −X), for a rig with no `sails`
   * handles. The renderer swaps visibility between the pair and only ever
   * applies POSITIVE scale.x — mirroring one mesh with scale.x = −1 renders it
   * inside-out (inverted winding + normals), which turned the sails black on
   * port tack.
   */
  mainsailPort?: Object3D
  jibSailPort?: Object3D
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
