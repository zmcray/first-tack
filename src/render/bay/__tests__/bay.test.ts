import { Mesh, type Material } from 'three'
import { describe, expect, it } from 'vitest'
import { createBay } from '../index'
import { MIN_STANDOFF_M, SKIRT_M } from '../geography'
import { gradeForRange, rangeGraded } from '../palette'

const meshesOf = (root: ReturnType<typeof createBay>): Mesh[] => {
  const found: Mesh[] = []
  root.traverse((object) => {
    if (object instanceof Mesh) found.push(object)
  })
  return found
}

const named = (root: ReturnType<typeof createBay>, name: string): Mesh => {
  const found = root.getObjectByName(name)
  expect(found, `missing mesh "${name}"`).toBeInstanceOf(Mesh)
  return found as Mesh
}

const vertices = (mesh: Mesh): { x: number; y: number; z: number }[] => {
  const position = mesh.geometry.getAttribute('position')
  return Array.from({ length: position.count }, (_, i) => ({
    x: position.getX(i),
    y: position.getY(i),
    z: position.getZ(i),
  }))
}

const buffers = (root: ReturnType<typeof createBay>): number[][] =>
  meshesOf(root).flatMap((mesh) => [
    Array.from(mesh.geometry.getAttribute('position').array as ArrayLike<number>),
    Array.from(mesh.geometry.getAttribute('color').array as ArrayLike<number>),
  ])

const saturation = (rgb: { r: number; g: number; b: number }): number =>
  Math.max(rgb.r, rgb.g, rgb.b) - Math.min(rgb.r, rgb.g, rgb.b)

describe('createBay', () => {
  it('builds the same bay every time, from finite geometry', () => {
    expect(buffers(createBay())).toEqual(buffers(createBay()))
    for (const mesh of meshesOf(createBay())) {
      const values = Array.from(mesh.geometry.getAttribute('position').array as ArrayLike<number>)
      expect(values.length, `${mesh.name} is empty`).toBeGreaterThan(0)
      expect(values.every(Number.isFinite), `${mesh.name} has non-finite vertices`).toBe(true)
    }
  })

  it('draws the whole bay in a handful of merged meshes', () => {
    // The point of the meshwork accumulator. A Mesh per building would be well
    // over a hundred draw calls for something that occupies a strip of horizon.
    expect(meshesOf(createBay()).length).toBeLessThanOrEqual(12)
  })

  it('leaves every material in the scene fog, so distance can dissolve it', () => {
    // The single most important assertion in this file. The layer this replaced
    // rendered at full near-field contrast several kilometres out, which made
    // the most distant object in frame the sharpest thing in it. Opting a
    // "background" layer out of fog is the tempting way to reintroduce that.
    // `fog` lives on the concrete material subclasses, not on three's Material
    // base type, so it has to be reached through a narrowing cast.
    const materials = new Set<Material & { fog?: boolean }>()
    for (const mesh of meshesOf(createBay())) {
      for (const m of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) materials.add(m)
    }
    expect(materials.size).toBeGreaterThan(0)
    for (const material of materials) expect(material.fog, `${material.type} is unfogged`).toBe(true)
  })

  it('keeps every shore outside the boat’s water and out from under the sea', () => {
    for (const mesh of meshesOf(createBay())) {
      for (const v of vertices(mesh)) {
        expect(Math.hypot(v.x, v.z), `${mesh.name} crowds the bay`).toBeGreaterThan(MIN_STANDOFF_M)
        // Nothing may hang below the skirt: geometry deep under the water plane
        // is what showed through the sea wherever something else had already
        // written depth there.
        expect(v.y, `${mesh.name} dips below the skirt`).toBeGreaterThanOrEqual(SKIRT_M)
      }
    }
  })

  it('puts Miami west and the keys east, in the render frame’s compass', () => {
    const bay = createBay()
    for (const name of ['mainland-shore', 'mainland-towers', 'mainland-glass', 'mainland-lights']) {
      expect(vertices(named(bay, name)).every((v) => v.x < 0), `${name} is not west`).toBe(true)
    }
    for (const name of ['keys-beach', 'keys-canopy', 'cape-florida-light', 'stiltsville']) {
      expect(vertices(named(bay, name)).every((v) => v.x > 0), `${name} is not east`).toBe(true)
    }
  })

  it('gives Miami height and the keys none — the silhouette is the recognition cue', () => {
    const bay = createBay()
    const top = (name: string): number => Math.max(...vertices(named(bay, name)).map((v) => v.y))

    // A real Brickell/downtown skyline runs past 280 m.
    expect(top('mainland-towers')).toBeGreaterThan(200)
    expect(top('keys-beach')).toBeLessThan(4)

    // Key Biscayne is mangrove on a sandbar with Australian pine standing out
    // of it. Guard the SHAPE, not just the ceiling: the bulk of the fringe has
    // to stay low and flat (that flatness is the recognition cue), and only a
    // scatter of pines may break it. A single max-height bound would pass just
    // as happily on a solid 34 m wall.
    const canopy = vertices(named(bay, 'keys-canopy')).map((v) => v.y)
    const fringe = canopy.filter((y) => y < 26).length / canopy.length
    expect(fringe).toBeGreaterThan(0.55)
    // Casuarina gets to about 35 m and no further; past that it is a wall.
    expect(top('keys-canopy')).toBeLessThan(40)
    expect(top('keys-canopy')).toBeGreaterThan(28)
  })

  it('stands the Cape Florida light clear above its own treeline', () => {
    const bay = createBay()
    const tower = vertices(named(bay, 'cape-florida-light'))
    const height = Math.max(...tower.map((v) => v.y))
    // The real tower is 29 m. It only works as a landmark if it out-tops the
    // canopy beside it by enough to be seen over it.
    expect(height).toBeGreaterThan(28)
    expect(height).toBeLessThan(36)
    // Slim: the whole point is a needle, not a block.
    const spread = Math.max(...tower.map((v) => v.x)) - Math.min(...tower.map((v) => v.x))
    expect(spread).toBeLessThan(45)
  })

  it('leaves open water under every Stiltsville house', () => {
    const stilts = vertices(named(createBay(), 'stiltsville'))
    // The identifying feature is the gap. Pilings reach the skirt; the deck and
    // everything above it must start well clear of the water, or the cluster
    // reads as a small island instead of houses standing in the sea.
    const decks = stilts.filter((v) => v.y > SKIRT_M + 0.1)
    expect(decks.length).toBeGreaterThan(0)
    expect(Math.min(...decks.map((v) => v.y))).toBeGreaterThan(3)
  })
})

describe('distance grading', () => {
  it('flattens and desaturates harder the further out a layer sits', () => {
    const near = gradeForRange(1700)
    const far = gradeForRange(3000)
    expect(far.flatten).toBeGreaterThan(near.flatten)
    expect(far.desaturate).toBeGreaterThan(near.desaturate)
    // Bounded: a layer that flattened to 1.0 would be a single flat colour, and
    // the silhouette is the only thing carrying the shape at that range.
    expect(far.flatten).toBeLessThan(0.85)
  })

  it('collapses a far layer’s internal contrast more than a near one’s', () => {
    const hues = [0x59606e, 0x2c3b2a, 0xc9bda0]
    const near = rangeGraded(hues, 1700)
    const far = rangeGraded(hues, 3000)
    const spread = (colors: ReturnType<typeof rangeGraded>): number => {
      const luma = colors.map((c) => c.r * 0.2126 + c.g * 0.7152 + c.b * 0.0722)
      return Math.max(...luma) - Math.min(...luma)
    }
    expect(spread(far)).toBeLessThan(spread(near))
    expect(Math.max(...far.map(saturation))).toBeLessThan(Math.max(...near.map(saturation)))
  })
})
