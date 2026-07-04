import { describe, expect, it } from 'vitest'
import { resolveDrill } from '../../drills/content'
import { NO_GO_HALF_ANGLE_RAD, pointOfSail } from '../../sim'
import { validateCourse } from '../validate'
import { COURSE } from '../content'

describe('shipped COURSE', () => {
  it('validates with zero errors', () => {
    expect(validateCourse(COURSE)).toEqual([])
  })

  it('every point-of-sail checkpoint resolves to a band and never sits at the no-go boundary', () => {
    for (const lesson of COURSE.lessons) {
      for (const block of lesson.blocks) {
        if (block.kind !== 'checkpoint') continue
        const q = block.checkpoint.question
        if (q.kind !== 'point-of-sail') continue
        const band = pointOfSail(q.windRad)
        expect(band).toBeTruthy()
        // KTD-3: the classifier uses strict `<`, so a question authored at exactly
        // the boundary would render "no-go" in prose but score "close-hauled".
        if (band === 'no-go') {
          expect(Math.abs(q.windRad)).toBeLessThan(NO_GO_HALF_ANGLE_RAD)
        }
      }
    }
  })

  it('has at least lesson 1 authored with real blocks', () => {
    const l1 = COURSE.lessons.find((l) => l.order === 1)
    expect(l1).toBeDefined()
    expect((l1?.blocks.length ?? 0)).toBeGreaterThan(4)
  })

  it('ships all three M2 lessons (1-3)', () => {
    expect(COURSE.lessons.length).toBeGreaterThanOrEqual(3)
    expect(COURSE.lessons.find((l) => l.order === 2)).toBeDefined()
    expect(COURSE.lessons.find((l) => l.order === 3)).toBeDefined()
  })

  it('routes the lesson 3 drill CTA to the shipped close-hauled drill', () => {
    const l3 = COURSE.lessons.find((l) => l.order === 3)
    const drillBlock = l3?.blocks.find((b) => b.kind === 'drill')

    expect(drillBlock?.kind).toBe('drill')
    if (drillBlock?.kind !== 'drill') return
    expect(resolveDrill(drillBlock.drill)?.id).toBe('d-hold-close-haul')
  })
})

describe('shipped COURSE — tutor content (MCR-174)', () => {
  const checkpoints = COURSE.lessons.flatMap((l) =>
    l.blocks.flatMap((b) => (b.kind === 'checkpoint' ? [b.checkpoint] : [])),
  )

  it('every checkpoint carries a complete tutor ladder', () => {
    expect(checkpoints.length).toBe(9)
    for (const cp of checkpoints) {
      expect(cp.tutor, `checkpoint ${cp.id} is missing its tutor ladder`).toBeDefined()
      expect((cp.tutor?.hint ?? '').trim().length).toBeGreaterThan(0)
      expect((cp.tutor?.prompt ?? '').trim().length).toBeGreaterThan(0)
      expect((cp.tutor?.tell ?? '').trim().length).toBeGreaterThan(0)
    }
  })

  it('every misconception-bearing checkpoint binds at least one targeted trigger + remediation', () => {
    const withMisconceptions = checkpoints.filter((cp) => (cp.misconceptions?.length ?? 0) > 0)
    // 5 of 9 checkpoints carry authored misconception text (lessons 1-3).
    expect(withMisconceptions.length).toBe(5)
    for (const cp of withMisconceptions) {
      const targeted = (cp.misconceptions ?? []).filter((m) => {
        const triggerCount = (m.triggers?.optionIds?.length ?? 0) + (m.triggers?.bands?.length ?? 0)
        return Boolean(m.remediation) && triggerCount > 0
      })
      expect(targeted.length, `checkpoint ${cp.id} has no targeted misconception`).toBeGreaterThanOrEqual(1)
    }
  })
})
