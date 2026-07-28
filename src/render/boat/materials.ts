import {
  BoxGeometry,
  Color,
  DataTexture,
  DoubleSide,
  LinearFilter,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  RGBAFormat,
  RepeatWrapping,
  UnsignedByteType,
} from 'three'
import { RENDER_PARAMS } from '../renderParams'
import type { TelltaleMetadata, TelltaleSail, TelltaleSide } from './rigContract'

/**
 * Material factories for the boat. Each call returns its own instance so
 * scene.ts's dispose() sweep frees them cleanly; envMapIntensity is what makes
 * the baked sky environment read on them.
 */

const P = RENDER_PARAMS.palette
const B = RENDER_PARAMS.boat

/** Glossy varnished mahogany ... the warm bright-finished topsides of the mockup. */
export const brightwork = (): MeshStandardMaterial =>
  new MeshStandardMaterial({
    color: new Color(P.mahogany),
    roughness: 0.3,
    metalness: 0.0,
    envMapIntensity: B.hullEnvIntensity,
    side: DoubleSide,
  })

/** Satin marine paint for the cream deck + cabin (light against the wood). */
export const painted = (color: number, roughness = 0.5): MeshStandardMaterial =>
  new MeshStandardMaterial({
    color: new Color(color),
    roughness,
    metalness: 0.0,
    envMapIntensity: B.hullEnvIntensity * 0.7,
    side: DoubleSide,
  })

/** Flat dark paint for antifoul / fittings. */
export const paint = (color: number, roughness = 0.55): MeshStandardMaterial =>
  new MeshStandardMaterial({
    color: new Color(color),
    roughness,
    metalness: 0.0,
    envMapIntensity: B.hullEnvIntensity * 0.4,
    side: DoubleSide,
  })

/** Pale varnished wood spar for the mast + boom. */
export const sparWood = (): MeshStandardMaterial =>
  new MeshStandardMaterial({
    color: new Color(P.woodSpar),
    roughness: 0.34,
    metalness: 0.0,
    envMapIntensity: B.sparEnvIntensity,
  })

/** Thin dark standing rigging wire. */
export const wire = (): MeshStandardMaterial =>
  new MeshStandardMaterial({
    color: new Color(P.tar),
    roughness: 0.5,
    metalness: 0.3,
    envMapIntensity: 0.6,
  })

/** Brushed stainless deck fittings: stanchions, pulpit rail, cleats. */
export const sparGrey = (): MeshStandardMaterial =>
  new MeshStandardMaterial({
    color: new Color(P.spar),
    roughness: 0.35,
    metalness: 0.55,
    envMapIntensity: B.sparEnvIntensity,
  })

/** Smoked cabin glazing ... low roughness so it catches a bright sky glint. */
export const glass = (): MeshStandardMaterial =>
  new MeshStandardMaterial({
    color: new Color(P.window),
    roughness: 0.12,
    metalness: 0.3,
    envMapIntensity: 1.3,
  })

/**
 * Faint cross-cut panel seams baked into a tileable luminance texture: near-white
 * cloth ruled with a thin slightly-darker line every eighth of the height. It
 * multiplies the sailcloth color, so the seams read as soft creases catching the
 * light rather than printed lines. UV.y runs foot->head, so the lines land
 * horizontal across the sail like a real cross-cut main.
 */
const makeSailcloth = (): DataTexture => {
  const w = 8
  const h = 256
  const data = new Uint8Array(w * h * 4)
  const panel = h / 8
  for (let y = 0; y < h; y++) {
    const ry = y % panel
    const seam = ry < 2 ? 224 : 252
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4
      data[i] = seam
      data[i + 1] = seam
      data[i + 2] = seam
      data[i + 3] = 255
    }
  }
  const tex = new DataTexture(data, w, h, RGBAFormat, UnsignedByteType)
  tex.wrapS = RepeatWrapping
  tex.wrapT = RepeatWrapping
  tex.minFilter = LinearFilter
  tex.magFilter = LinearFilter
  tex.needsUpdate = true
  return tex
}

const SAILCLOTH_MAP = makeSailcloth()

/** Matte warm sailcloth, lit on both faces and softly by the sky. A whisper of
 *  warm emissive stands in for light transmitting through backlit canvas. */
export const canvas = (): MeshStandardMaterial =>
  new MeshStandardMaterial({
    color: new Color(P.sailcloth),
    roughness: 0.82,
    metalness: 0,
    map: SAILCLOTH_MAP,
    emissive: new Color(0x3a2c1a),
    emissiveIntensity: 0.45,
    envMapIntensity: B.sailEnvIntensity,
    side: DoubleSide,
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
