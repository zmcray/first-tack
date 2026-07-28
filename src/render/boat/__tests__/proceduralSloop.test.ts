import { describe, expect, it } from 'vitest'
import { Group, Vector3, type Mesh, type Object3D } from 'three'
import { createProceduralSloop } from '../proceduralSloop'
import { RIG_NODE_NAMES, validateRig } from '../rigContract'

/** Walk .parent up from `node`; true if `ancestor` is anywhere above it. */
const isDescendantOf = (node: Object3D, ancestor: Object3D): boolean => {
  let cur: Object3D | null = node.parent
  while (cur) {
    if (cur === ancestor) return true
    cur = cur.parent
  }
  return false
}

describe('createProceduralSloop', () => {
  it('returns a rig with all transform and pivot handles defined', () => {
    const rig = createProceduralSloop()
    expect(rig.root).toBeDefined()
    expect(rig.yaw).toBeDefined()
    expect(rig.heel).toBeDefined()
    expect(rig.boom).toBeDefined()
    expect(rig.jib).toBeDefined()
    expect(rig.rudder).toBeDefined()
    expect(rig.mastheadMount).toBeDefined()
  })

  it('satisfies the rig contract (validateRig passes, nothing missing)', () => {
    const rig = createProceduralSloop()
    const result = validateRig(rig.root)
    expect(result.ok).toBe(true)
    expect(result.missing).toEqual([])
  })

  it('nests the transform groups root → yaw → heel', () => {
    const rig = createProceduralSloop()
    expect(rig.yaw.parent).toBe(rig.root)
    expect(rig.heel.parent).toBe(rig.yaw)
  })

  it('parents boom, jib, and rudder under heel', () => {
    const rig = createProceduralSloop()
    expect(isDescendantOf(rig.boom, rig.heel)).toBe(true)
    expect(isDescendantOf(rig.jib, rig.heel)).toBe(true)
    expect(isDescendantOf(rig.rudder, rig.heel)).toBe(true)
    // And by name, the contract nodes resolve under heel too.
    expect(rig.heel.getObjectByName('boom')).toBeTruthy()
    expect(rig.heel.getObjectByName('jib')).toBeTruthy()
    expect(rig.heel.getObjectByName('rudder')).toBeTruthy()
    expect(rig.heel.getObjectByName('hull')).toBeTruthy()
    expect(rig.heel.getObjectByName('mast')).toBeTruthy()
    expect(rig.heel.getObjectByName('mastheadMount')).toBeTruthy()
  })

  it('positions pivots so the geometry reads correctly (aft/forward/above)', () => {
    const rig = createProceduralSloop()
    rig.root.updateMatrixWorld(true)
    // Rudder is at the stern (+Z), jib is forward (-Z), gooseneck above deck.
    // The jib pivot hangs off a mount raked onto the forestay, so its own
    // position is the origin of that mount — the claim is about where it ends
    // up in the boat, which is what the world transform answers.
    expect(rig.rudder.position.z).toBeGreaterThan(0)
    expect(rig.jib.getWorldPosition(new Vector3()).z).toBeLessThan(0)
    expect(rig.boom.position.y).toBeGreaterThan(0)
  })

  it('exposes the boom as a live rotatable pivot', () => {
    const rig = createProceduralSloop()
    rig.boom.rotation.y = 0.5
    expect(rig.boom.rotation.y).toBe(0.5)
  })

  it('carries a tiller on the rudder pivot that reaches forward into the cockpit', () => {
    const rig = createProceduralSloop()
    const tiller = rig.rudder.getObjectByName('tiller')
    expect(tiller).toBeTruthy()
    // The tiller is a child of the rudder pivot (so it shares its rotation)...
    expect(tiller!.parent).toBe(rig.rudder)
    // ...and extends FORWARD (-Z) from the rudder head, opposite the blade (+Z).
    expect(tiller!.position.z).toBeLessThan(0)
  })

  it('swings the tiller to the OPPOSITE side of the turn (the tiller lesson)', () => {
    const rig = createProceduralSloop()
    const tiller = rig.rudder.getObjectByName('tiller')!
    const headWorldX = (): number => {
      rig.root.updateMatrixWorld(true)
      return tiller.getWorldPosition(new Vector3()).x
    }
    // + helm = starboard turn ⇒ the tiller head must go to PORT (world -X).
    rig.rudder.rotation.y = 0.4
    expect(headWorldX()).toBeLessThan(0)
    // - helm = port turn ⇒ the tiller head goes to STARBOARD (world +X).
    rig.rudder.rotation.y = -0.4
    expect(headWorldX()).toBeGreaterThan(0)
  })

  it('exposes the sail meshes, parented to their booms for the leeward-belly flip', () => {
    const rig = createProceduralSloop()
    expect(rig.mainsail).toBeDefined()
    expect(rig.jibSail).toBeDefined()
    expect(isDescendantOf(rig.mainsail!, rig.boom)).toBe(true)
    expect(isDescendantOf(rig.jibSail!, rig.jib)).toBe(true)
  })

  it('builds each sail as ONE indexed grid, so the cloth shades smooth instead of faceted', () => {
    const rig = createProceduralSloop()
    for (const sail of [rig.mainsail!, rig.jibSail!] as Mesh[]) {
      const geo = sail.geometry
      // Indexed is the whole point: a non-indexed grid gives every triangle its
      // own flat normal, which is what made the old sails band and facet.
      expect(geo.getIndex()).not.toBeNull()
      const pos = geo.getAttribute('position')
      // Every vertex is shared by up to six triangles, so there must be far
      // fewer of them than the index count.
      expect(pos.count).toBeLessThan(geo.getIndex()!.count / 2)
      // Enough resolution that a cambered, twisted surface reads as a curve.
      expect(pos.count).toBeGreaterThan(1500)
    }
  })

  it('maps sail UVs into (chord, height) parameter space, spanning the full sail', () => {
    const rig = createProceduralSloop()
    // The cloth maps (seams, corner patches, batten pockets) are drawn in this
    // space, so a seam at v = k has to land on the same panel line on any sail.
    for (const sail of [rig.mainsail!, rig.jibSail!] as Mesh[]) {
      const uv = sail.geometry.getAttribute('uv')
      let minU = Infinity
      let maxU = -Infinity
      let minV = Infinity
      let maxV = -Infinity
      for (let i = 0; i < uv.count; i++) {
        minU = Math.min(minU, uv.getX(i))
        maxU = Math.max(maxU, uv.getX(i))
        minV = Math.min(minV, uv.getY(i))
        maxV = Math.max(maxV, uv.getY(i))
      }
      expect(minU).toBeCloseTo(0, 6)
      expect(maxU).toBeCloseTo(1, 6)
      expect(minV).toBeCloseTo(0, 6)
      expect(maxV).toBeCloseTo(1, 6)
    }
  })

  it('exposes live sail-shape handles, since twist cannot be baked into a mesh', () => {
    const rig = createProceduralSloop()
    expect(rig.sails).toBeDefined()
    for (const handle of [rig.sails!.main, rig.sails!.jib]) {
      handle.setShape({ fill: -0.8, twistRad: 0.31, draftPos: 0.5, flutter: 0.25, time: 4 })
      expect(handle.shape.fill).toBeCloseTo(-0.8, 12)
      expect(handle.shape.twistRad).toBeCloseTo(0.31, 12)
    }
  })
})

describe('validateRig', () => {
  it('fails informatively for an empty tree, listing every missing node', () => {
    const result = validateRig(new Group())
    expect(result.ok).toBe(false)
    expect(result.missing).toEqual([...RIG_NODE_NAMES])
  })
})
