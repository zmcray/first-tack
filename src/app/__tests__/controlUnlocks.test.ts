import { describe, expect, it } from 'vitest'
import { COURSE_ID, COURSE_VERSION } from '../../lessons/content'
import { emptyProgress } from '../../lessons/progress'
import type { Progress } from '../../lessons/schema'
import { deriveControlUnlocks, isControlActionUnlocked } from '../controlUnlocks'

const progressWithComplete = (lessonIds: readonly string[]): Progress => ({
  ...emptyProgress(COURSE_ID, COURSE_VERSION),
  lessons: Object.fromEntries(
    lessonIds.map((lessonId) => [
      lessonId,
      {
        status: 'complete' as const,
        completedAt: 1,
        lastVisitedAt: 1,
        checkpoints: {},
      },
    ]),
  ),
})

describe('control unlocks', () => {
  it('locks all sailing controls before the learner completes lessons', () => {
    const unlocks = deriveControlUnlocks(emptyProgress(COURSE_ID, COURSE_VERSION))
    expect(unlocks.map((unlock) => [unlock.id, unlock.unlocked])).toEqual([
      ['tiller', false],
      ['main-sheet', false],
      ['jib-sheet', false],
    ])
    expect(isControlActionUnlocked('rudder-port', unlocks)).toBe(false)
    expect(isControlActionUnlocked('main-in', unlocks)).toBe(false)
  })

  it('unlocks one control group per completed lesson', () => {
    const afterLesson1 = deriveControlUnlocks(progressWithComplete(['l1-boat-and-language']))
    expect(isControlActionUnlocked('rudder-starboard', afterLesson1)).toBe(true)
    expect(isControlActionUnlocked('main-in', afterLesson1)).toBe(false)

    const afterLesson2 = deriveControlUnlocks(
      progressWithComplete(['l1-boat-and-language', 'l2-where-is-the-wind']),
    )
    expect(isControlActionUnlocked('main-ease', afterLesson2)).toBe(true)
    expect(isControlActionUnlocked('jib-in', afterLesson2)).toBe(false)

    const afterLesson3 = deriveControlUnlocks(
      progressWithComplete(['l1-boat-and-language', 'l2-where-is-the-wind', 'l3-points-of-sail']),
    )
    expect(isControlActionUnlocked('jib-ease', afterLesson3)).toBe(true)
  })
})
