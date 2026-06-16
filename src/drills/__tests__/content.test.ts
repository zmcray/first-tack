import { describe, expect, it } from 'vitest'
import { DRILLS, resolveDrill } from '../content'
import { emittableGaps, validateDrills } from '../validate'
import type { DrillRef } from '../../lessons/schema'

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

describe('resolveDrill (lesson→drill router)', () => {
  const ref = (over: Partial<DrillRef>): DrillRef => ({ id: 'x', subSkill: 'boat-tour', label: '', ...over })

  it('resolves by drill id first, even when the sub-skill differs', () => {
    expect(resolveDrill(ref({ id: 'd-hold-close-haul', subSkill: 'tack-through-gate' }))?.id).toBe('d-hold-close-haul')
  })

  it('falls back to sub-skill when no id matches', () => {
    expect(resolveDrill(ref({ id: 'nope', subSkill: 'hold-close-hauled' }))?.id).toBe('d-hold-close-haul')
  })

  it('returns undefined for an unbuilt drill (lesson CTA falls back to free-sail)', () => {
    expect(resolveDrill(ref({ id: 'l1-drill-boat-tour', subSkill: 'boat-tour' }))).toBeUndefined()
  })
})
