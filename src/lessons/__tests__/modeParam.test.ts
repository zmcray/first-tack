import { describe, expect, it } from 'vitest'
import { parseLessonId, parseView, viewToSearch } from '../modeParam'

describe('modeParam', () => {
  it('parses ?view=lessons to lessons', () => {
    expect(parseView('?view=lessons')).toBe('lessons')
  })

  it('defaults to free-sail for absent or garbage params', () => {
    expect(parseView('')).toBe('free-sail')
    expect(parseView('?view=wat')).toBe('free-sail')
    expect(parseView('?gallery')).toBe('free-sail')
  })

  it('parses ?view=drills to drills', () => {
    expect(parseView('?view=drills')).toBe('drills')
    expect(viewToSearch('drills')).toBe('?view=drills')
  })

  it('round-trips', () => {
    expect(parseView(viewToSearch('lessons'))).toBe('lessons')
    expect(parseView(viewToSearch('drills'))).toBe('drills')
    expect(parseView(viewToSearch('free-sail'))).toBe('free-sail')
    expect(viewToSearch('free-sail')).toBe('')
  })

  it('serializes a lesson deep link only for the lessons view', () => {
    expect(viewToSearch('lessons', { lessonId: 'lesson-02-where-is-the-wind' })).toBe(
      '?view=lessons&lesson=lesson-02-where-is-the-wind',
    )
    expect(viewToSearch('lessons', { lessonId: '' })).toBe('?view=lessons')
    expect(viewToSearch('free-sail', { lessonId: 'lesson-01-boat-and-language' })).toBe('')
    expect(viewToSearch('drills', { lessonId: 'lesson-01-boat-and-language' })).toBe('?view=drills')
  })

  it('parses lesson ids only from valid lessons routes', () => {
    expect(parseLessonId('?view=lessons&lesson=lesson-03-points-of-sail')).toBe('lesson-03-points-of-sail')
    expect(parseLessonId('?lesson=lesson-03-points-of-sail')).toBeNull()
    expect(parseLessonId('?view=drills&lesson=lesson-03-points-of-sail')).toBeNull()
    expect(parseLessonId('?view=lessons&lesson=')).toBeNull()
  })
})
