import { describe, expect, it } from 'vitest'
import { NO_GO_HALF_ANGLE_RAD, toRad } from '../../sim'
import type { PointOfSail } from '../../sim'
import { normalizeDiagramRef, validateCourse, validateLesson } from '../validate'
import type { Course, Lesson, LessonBlock } from '../schema'

const prose = (id: string): LessonBlock => ({ kind: 'prose', id, body: 'text' })

const mc = (id: string, checkpointId: string): LessonBlock => ({
  kind: 'checkpoint',
  id,
  checkpoint: {
    id: checkpointId,
    prompt: 'q',
    question: {
      kind: 'multiple-choice',
      options: [
        { id: 'a', label: 'A' },
        { id: 'b', label: 'B' },
      ],
      answerId: 'a',
    },
  },
})

const lesson = (over: Partial<Lesson> = {}): Lesson => ({
  id: 'l1',
  order: 1,
  title: 'Lesson One',
  objectives: ['learn'],
  blocks: [prose('p1'), mc('c1', 'cp1')],
  ...over,
})

const course = (lessons: Lesson[]): Course => ({ id: 'first-tack-v1', version: 1, lessons })

describe('validateCourse / validateLesson', () => {
  it('accepts a valid single-lesson course', () => {
    expect(validateCourse(course([lesson()]))).toEqual([])
  })

  it('flags a duplicate block id within a lesson', () => {
    const errs = validateLesson(lesson({ blocks: [prose('dup'), prose('dup')] }))
    expect(errs.some((e) => e.message.includes('duplicate block id "dup"'))).toBe(true)
  })

  it('flags a duplicate checkpoint id across the course', () => {
    const l1 = lesson({ id: 'l1', order: 1, blocks: [mc('b1', 'shared')] })
    const l2 = lesson({ id: 'l2', order: 2, blocks: [mc('b2', 'shared')] })
    const errs = validateCourse(course([l1, l2]))
    expect(errs.some((e) => e.message.includes('duplicate checkpoint id "shared"'))).toBe(true)
  })

  it('flags a duplicate lesson id and a duplicate order', () => {
    const errs = validateCourse(course([lesson({ id: 'x', order: 1 }), lesson({ id: 'x', order: 1 })]))
    expect(errs.some((e) => e.message.includes('duplicate lesson id "x"'))).toBe(true)
    expect(errs.some((e) => e.message.includes('duplicate lesson order 1'))).toBe(true)
  })

  it('flags a duplicate option id and an answerId not in the options', () => {
    const bad: LessonBlock = {
      kind: 'checkpoint',
      id: 'b',
      checkpoint: {
        id: 'cp',
        prompt: 'q',
        question: {
          kind: 'identify',
          options: [
            { id: 'dup', label: 'A' },
            { id: 'dup', label: 'B' },
          ],
          answerId: 'missing',
        },
      },
    }
    const errs = validateLesson(lesson({ blocks: [bad] }))
    expect(errs.some((e) => e.message.includes('duplicate option id "dup"'))).toBe(true)
    expect(errs.some((e) => e.message.includes('answerId "missing"'))).toBe(true)
  })

  it('flags an unknown lesson in `requires`', () => {
    const errs = validateCourse(course([lesson({ id: 'l1', order: 1, requires: ['ghost'] })]))
    expect(errs.some((e) => e.message.includes('requires unknown lesson "ghost"'))).toBe(true)
  })

  it('carries reserved EMT fields through without error', () => {
    const withEmt: LessonBlock = {
      kind: 'checkpoint',
      id: 'b',
      checkpoint: {
        id: 'cp',
        prompt: 'q',
        question: { kind: 'point-of-sail', windRad: 1 },
        expectations: [{ id: 'e1', text: 'names the band' }],
        misconceptions: [{ id: 'm1', text: 'thinks downwind is calm' }],
      },
    }
    expect(validateLesson(lesson({ blocks: [withEmt] }))).toEqual([])
  })
})

describe('normalizeDiagramRef', () => {
  it('clamps trim into [0,1] and drops NaN to undefined', () => {
    expect(normalizeDiagramRef({ type: 'trim', initialTrim: 1.5 })).toMatchObject({ initialTrim: 1 })
    expect(normalizeDiagramRef({ type: 'trim', initialTrim: -0.2 })).toMatchObject({ initialTrim: 0 })
    expect(normalizeDiagramRef({ type: 'trim', initialTrim: NaN }).type === 'trim' && normalizeDiagramRef({ type: 'trim', initialTrim: NaN })).toMatchObject({ initialTrim: undefined })
  })

  it('drops a non-finite points-of-sail wind angle to undefined', () => {
    const out = normalizeDiagramRef({ type: 'points-of-sail', initialWindRad: Number.POSITIVE_INFINITY })
    expect(out).toMatchObject({ type: 'points-of-sail', initialWindRad: undefined })
  })

  it('clamps an out-of-range maneuver frame into the sequence', () => {
    const out = normalizeDiagramRef({ type: 'maneuver', maneuver: 'tack', initialFrame: 999 })
    if (out.type !== 'maneuver') throw new Error('expected maneuver')
    expect(out.initialFrame).toBeGreaterThanOrEqual(0)
    expect(out.initialFrame).toBeLessThan(99)
  })

  it('keeps a valid wind angle (sanity-check the sim boundary constant is importable)', () => {
    const out = normalizeDiagramRef({ type: 'points-of-sail', initialWindRad: NO_GO_HALF_ANGLE_RAD })
    expect(out).toMatchObject({ initialWindRad: NO_GO_HALF_ANGLE_RAD })
  })

  it('clamps a negative maneuver frame to 0', () => {
    const out = normalizeDiagramRef({ type: 'maneuver', maneuver: 'tack', initialFrame: -5 })
    if (out.type !== 'maneuver') throw new Error('expected maneuver')
    expect(out.initialFrame).toBe(0)
  })

  it('drops a non-finite trim windAngleRad to undefined', () => {
    expect(normalizeDiagramRef({ type: 'trim', windAngleRad: NaN })).toMatchObject({ windAngleRad: undefined })
  })
})

describe('validation edge cases', () => {
  it('rejects a non-finite point-of-sail windRad (the graded answer key)', () => {
    const block: LessonBlock = {
      kind: 'checkpoint',
      id: 'b',
      checkpoint: { id: 'cp', prompt: 'q', question: { kind: 'point-of-sail', windRad: NaN } },
    }
    const errs = validateLesson(lesson({ blocks: [block] }))
    expect(errs.some((e) => e.message.includes('windRad must be a finite number'))).toBe(true)
  })

  it('accepts a finite point-of-sail windRad', () => {
    const block: LessonBlock = {
      kind: 'checkpoint',
      id: 'b',
      checkpoint: { id: 'cp', prompt: 'q', question: { kind: 'point-of-sail', windRad: 1.4 } },
    }
    expect(validateLesson(lesson({ blocks: [block] }))).toEqual([])
  })

  it('flags a missing course id', () => {
    const errs = validateCourse({ id: '', version: 1, lessons: [] })
    expect(errs.some((e) => e.message.includes('course id is required'))).toBe(true)
  })

  it('flags missing required lesson fields (title, order, objectives)', () => {
    const errs = validateLesson(lesson({ title: '', order: NaN, objectives: [] }))
    expect(errs.some((e) => e.message.includes('title is required'))).toBe(true)
    expect(errs.some((e) => e.message.includes('order must be a finite number'))).toBe(true)
    expect(errs.some((e) => e.message.includes('at least one objective'))).toBe(true)
  })
})

describe('tutor content validation', () => {
  const ladder = { hint: 'h', prompt: 'p', tell: 't' }

  const errsFor = (block: LessonBlock) => validateLesson(lesson({ blocks: [block] }))

  const choiceCheckpoint = (
    misconceptions: NonNullable<
      Extract<LessonBlock, { kind: 'checkpoint' }>['checkpoint']['misconceptions']
    >,
  ): LessonBlock => ({
    kind: 'checkpoint',
    id: 'b',
    checkpoint: {
      id: 'cp',
      prompt: 'q',
      question: {
        kind: 'multiple-choice',
        options: [
          { id: 'right', label: 'R' },
          { id: 'wrongA', label: 'A' },
        ],
        answerId: 'right',
      },
      misconceptions,
      tutor: ladder,
    },
  })

  it('accepts a well-formed tutor checkpoint (real wrong-answer triggers, complete ladder)', () => {
    const block: LessonBlock = {
      kind: 'checkpoint',
      id: 'b',
      checkpoint: {
        id: 'cp',
        prompt: 'q',
        question: {
          kind: 'multiple-choice',
          options: [
            { id: 'right', label: 'Right' },
            { id: 'wrongA', label: 'A' },
          ],
          answerId: 'right',
        },
        misconceptions: [{ id: 'm', text: 'x', triggers: { optionIds: ['wrongA'] }, remediation: 'r' }],
        tutor: ladder,
      },
    }
    expect(errsFor(block)).toEqual([])
  })

  it('flags a trigger optionId not among the question options', () => {
    const block = choiceCheckpoint([{ id: 'm', text: 'x', triggers: { optionIds: ['ghost'] } }])
    expect(errsFor(block).some((e) => e.message.includes('trigger optionId "ghost"'))).toBe(true)
  })

  it('flags a trigger that points at the CORRECT option (tutor only runs on wrong answers)', () => {
    const block = choiceCheckpoint([{ id: 'm', text: 'x', triggers: { optionIds: ['right'] } }])
    expect(errsFor(block).some((e) => e.message.includes('is the correct answer'))).toBe(true)
  })

  it('flags bands triggers on a choice question (kind mismatch)', () => {
    const block = choiceCheckpoint([{ id: 'm', text: 'x', triggers: { bands: ['run'] } }])
    expect(errsFor(block).some((e) => e.message.includes('bands triggers only apply to point-of-sail'))).toBe(true)
  })

  it('flags optionIds triggers on a point-of-sail question (kind mismatch)', () => {
    const block: LessonBlock = {
      kind: 'checkpoint',
      id: 'b',
      checkpoint: {
        id: 'cp',
        prompt: 'q',
        question: { kind: 'point-of-sail', windRad: toRad(90) },
        misconceptions: [{ id: 'm', text: 'x', triggers: { optionIds: ['no-go'] } }],
        tutor: ladder,
      },
    }
    expect(errsFor(block).some((e) => e.message.includes('optionIds triggers only apply'))).toBe(true)
  })

  it('flags a band trigger outside the point-of-sail union', () => {
    const block: LessonBlock = {
      kind: 'checkpoint',
      id: 'b',
      checkpoint: {
        id: 'cp',
        prompt: 'q',
        question: { kind: 'point-of-sail', windRad: toRad(90) },
        misconceptions: [{ id: 'm', text: 'x', triggers: { bands: ['nonsense' as PointOfSail] } }],
        tutor: ladder,
      },
    }
    expect(errsFor(block).some((e) => e.message.includes('not a valid point of sail'))).toBe(true)
  })

  it('flags a band trigger that points at the CORRECT band', () => {
    // windRad toRad(90) → beam-reach (the correct band); triggering on it is dead config.
    const block: LessonBlock = {
      kind: 'checkpoint',
      id: 'b',
      checkpoint: {
        id: 'cp',
        prompt: 'q',
        question: { kind: 'point-of-sail', windRad: toRad(90) },
        misconceptions: [{ id: 'm', text: 'x', triggers: { bands: ['beam-reach'] } }],
        tutor: ladder,
      },
    }
    expect(errsFor(block).some((e) => e.message.includes('is the correct answer'))).toBe(true)
  })

  it('flags the same wrong option claimed by two misconceptions', () => {
    const block: LessonBlock = {
      kind: 'checkpoint',
      id: 'b',
      checkpoint: {
        id: 'cp',
        prompt: 'q',
        question: {
          kind: 'multiple-choice',
          options: [{ id: 'right', label: 'R' }, { id: 'wrongA', label: 'A' }],
          answerId: 'right',
        },
        misconceptions: [
          { id: 'm1', text: 'x', triggers: { optionIds: ['wrongA'] } },
          { id: 'm2', text: 'y', triggers: { optionIds: ['wrongA'] } },
        ],
        tutor: ladder,
      },
    }
    expect(errsFor(block).some((e) => e.message.includes('claimed by more than one misconception'))).toBe(true)
  })

  it('flags an authored pump that is an empty string', () => {
    const block: LessonBlock = {
      kind: 'checkpoint',
      id: 'b',
      checkpoint: {
        id: 'cp',
        prompt: 'q',
        question: {
          kind: 'multiple-choice',
          options: [{ id: 'right', label: 'R' }, { id: 'wrongA', label: 'A' }],
          answerId: 'right',
        },
        tutor: { pump: '  ', hint: 'h', prompt: 'p', tell: 't' },
      },
    }
    expect(errsFor(block).some((e) => e.message.includes('pump, when present'))).toBe(true)
  })

  it('flags an empty ladder rung', () => {
    const block: LessonBlock = {
      kind: 'checkpoint',
      id: 'b',
      checkpoint: {
        id: 'cp',
        prompt: 'q',
        question: {
          kind: 'multiple-choice',
          options: [{ id: 'right', label: 'R' }, { id: 'wrongA', label: 'A' }],
          answerId: 'right',
        },
        tutor: { hint: 'h', prompt: '   ', tell: 't' },
      },
    }
    expect(errsFor(block).some((e) => e.message.includes('tutor ladder prompt must be a non-empty string'))).toBe(true)
  })

  it('accepts a legacy checkpoint with neither tutor nor triggers', () => {
    const block: LessonBlock = {
      kind: 'checkpoint',
      id: 'b',
      checkpoint: {
        id: 'cp',
        prompt: 'q',
        question: {
          kind: 'multiple-choice',
          options: [{ id: 'right', label: 'R' }, { id: 'wrongA', label: 'A' }],
          answerId: 'right',
        },
        misconceptions: [{ id: 'm', text: 'no triggers, just text' }],
      },
    }
    expect(errsFor(block)).toEqual([])
  })
})
