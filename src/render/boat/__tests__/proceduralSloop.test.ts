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
    // Rudder is at the stern (+Z), jib is forward (-Z), gooseneck above deck.
    expect(rig.rudder.position.z).toBeGreaterThan(0)
    expect(rig.jib.position.z).toBeLessThan(0)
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

  it('bakes the sail frame (luff/leech/foot) on the centerplane so a scale.x flip mirrors only the camber', () => {
    const rig = createProceduralSloop()
    // The draft is the lone +X offset; tack/head/clew sit at X=0. So the widest
    // vertex (the belly) is +X, and mirroring scale.x throws it cleanly to port.
    for (const sail of [rig.mainsail!, rig.jibSail!] as Mesh[]) {
      const pos = sail.geometry.getAttribute('position')
      let minX = Infinity
      let maxX = -Infinity
      for (let i = 0; i < pos.count; i++) {
        minX = Math.min(minX, pos.getX(i))
        maxX = Math.max(maxX, pos.getX(i))
      }
      expect(minX).toBeCloseTo(0, 6) // luff/leech/foot ride the centerplane
      expect(maxX).toBeGreaterThan(0) // camber bulges to +X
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
