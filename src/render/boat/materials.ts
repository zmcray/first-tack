import { BoxGeometry, Color, Mesh, MeshBasicMaterial, MeshPhysicalMaterial } from 'three'
import { RENDER_PARAMS } from '../renderParams'
import { sharedBoatTextures } from './textures/shared'
import type { TelltaleMetadata, TelltaleSail, TelltaleSide } from './rigContract'

/**
 * Materials shared across more than one part of the boat. Anything used by a
 * single module (hull finishes, deck joinery, cordage) lives with that module
 * instead; this file exists only for the handful that genuinely span them.
 *
 * Each call returns its own instance so scene.ts's dispose() sweep frees them
 * cleanly, and envMapIntensity is what makes the baked sky read on them.
 */

const P = RENDER_PARAMS.palette
const B = RENDER_PARAMS.boat

/**
 * A varnished spruce spar. The fine straight grain running the length of the
 * spar is what tells the eye it is wood and how long it is; a flat colour tube
 * of the same hue reads as painted dowel at any distance.
 */
export const sparWood = (): MeshPhysicalMaterial => {
  const shared = sharedBoatTextures()
  const albedo = shared.spar.albedo.clone()
  const normal = shared.spar.normal.clone()
  for (const t of [albedo, normal]) {
    t.repeat.set(1, 4)
    t.needsUpdate = true
  }
  const m = new MeshPhysicalMaterial({
    color: new Color(P.woodSpar),
    map: albedo,
    normalMap: normal,
    roughness: 0.24,
    metalness: 0,
    clearcoat: 0.5,
    clearcoatRoughness: 0.12,
    envMapIntensity: B.sparEnvIntensity,
  })
  m.normalScale.set(0.3, 0.3)
  return m
}

/** Brushed stainless / anodised alloy for small fittings. */
export const sparGrey = (): MeshPhysicalMaterial =>
  new MeshPhysicalMaterial({
    color: new Color(P.spar),
    roughness: 0.32,
    metalness: 0.7,
    envMapIntensity: B.sparEnvIntensity,
  })

/** A physical-side telltale. Paired yarns let the wind cue distinguish the
 * windward boundary layer from leeward separation on either tack. */
const telltale = (
  geometry: BoxGeometry,
  material: MeshBasicMaterial,
  sail: TelltaleSail,
  side: TelltaleSide,
  y: number,
  z: number,
  phase: number,
): Mesh => {
  const m = new Mesh(geometry, material)
  m.position.set(side === 'port' ? -0.11 : 0.11, y, z)
  // Named so the wind layer (MCR-169) can find and animate these from the sim
  // frame; they stay children of the boom/jib so they ride the sail.
  m.name = 'telltale'
  const metadata: TelltaleMetadata = { sail, side, phase }
  Object.assign(m.userData, metadata)
  return m
}

export const telltalePair = (
  geometry: BoxGeometry,
  materials: { readonly port: MeshBasicMaterial; readonly starboard: MeshBasicMaterial },
  sail: TelltaleSail,
  y: number,
  z: number,
  phase: number,
): [Mesh, Mesh] => [
  telltale(geometry, materials.port, sail, 'port', y, z, phase),
  telltale(geometry, materials.starboard, sail, 'starboard', y, z, phase + 1.7),
]
