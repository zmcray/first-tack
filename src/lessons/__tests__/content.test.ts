import { describe, expect, it } from 'vitest'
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
})
