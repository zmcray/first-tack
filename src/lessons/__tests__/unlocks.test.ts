import { describe, expect, it } from 'vitest'
import { isLessonUnlocked, nextUnlockedLesson, unlockState } from '../unlocks'
import type { Lesson, Progress } from '../schema'

const lesson = (id: string, order: number, requires?: readonly string[]): Lesson => ({
  id,
  order,
  title: id,
  objectives: [],
  requires,
  blocks: [],
})

const progress = (complete: readonly string[]): Progress => ({
  version: 1,
  courseId: 'course',
  courseVersion: 1,
  lessons: Object.fromEntries(
    complete.map((id) => [
      id,
      {
        status: 'complete' as const,
        completedAt: 1,
        lastVisitedAt: 1,
        checkpoints: {},
      },
    ]),
  ),
})

const lessons = [lesson('l1', 1), lesson('l2', 2, ['l1']), lesson('l3', 3, ['l2'])]

describe('lesson unlocks', () => {
  it('unlocks lessons with no prerequisites', () => {
    expect(isLessonUnlocked(lessons[0], progress([]))).toBe(true)
  })

  it('requires every prerequisite lesson to be complete', () => {
    expect(isLessonUnlocked(lessons[1], progress([]))).toBe(false)
    expect(isLessonUnlocked(lessons[1], progress(['l1']))).toBe(true)
    expect(isLessonUnlocked(lessons[2], progress(['l1']))).toBe(false)
    expect(isLessonUnlocked(lessons[2], progress(['l1', 'l2']))).toBe(true)
  })

  it('returns a stable per-lesson unlock map', () => {
    expect(unlockState(lessons, progress(['l1']))).toEqual({
      l1: true,
      l2: true,
      l3: false,
    })
  })

  it('skips locked lessons when finding next navigation target', () => {
    expect(nextUnlockedLesson(lessons, 'l1', progress([]))).toBeNull()
    expect(nextUnlockedLesson(lessons, 'l1', progress(['l1']))?.id).toBe('l2')
    expect(nextUnlockedLesson(lessons, 'l2', progress(['l1']))).toBeNull()
    expect(nextUnlockedLesson(lessons, 'l2', progress(['l1', 'l2']))?.id).toBe('l3')
  })
})
