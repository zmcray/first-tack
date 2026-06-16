import { describe, expect, it } from 'vitest'
import { DRILLS } from '../content'
import { emittableGaps, validateDrills } from '../validate'

describe('shipped DRILLS', () => {
  it('validates with zero errors', () => {
    expect(validateDrills(DRILLS)).toEqual([])
  })

  it('ships the 3 v1 drills binding existing sub-skills', () => {
    expect(DRILLS).toHaveLength(3)
    expect(DRILLS.map((d) => d.subSkill).sort()).toEqual(['hold-close-hauled', 'jibe-through-gate', 'tack-through-gate'])
  })

  it('every drill has task-gap-action copy for every gap its criterion can emit', () => {
    for (const d of DRILLS) {
      for (const gap of emittableGaps(d.criteria)) {
        expect((d.gapText[gap] ?? '').length, `${d.id} missing ${gap}`).toBeGreaterThan(0)
      }
    }
  })

  it('drill ids are unique and stable-looking (kebab, d- prefix)', () => {
    const ids = DRILLS.map((d) => d.id)
    expect(new Set(ids).size).toBe(ids.length)
    for (const id of ids) expect(id).toMatch(/^d-[a-z-]+$/)
  })
})
