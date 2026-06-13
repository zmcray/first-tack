import { describe, expect, it } from 'vitest'
import { Group, type Object3D } from 'three'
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
})

describe('validateRig', () => {
  it('fails informatively for an empty tree, listing every missing node', () => {
    const result = validateRig(new Group())
    expect(result.ok).toBe(false)
    expect(result.missing).toEqual([...RIG_NODE_NAMES])
  })
})
