import { describe, expect, it } from 'vitest'
import { COURSE_ID, COURSE_VERSION } from '../../lessons/content'
import { emptyProgress } from '../../lessons/progress'
import type { Progress } from '../../lessons/schema'
import { DRILLS } from '../content'
import { deriveDrillUnlocks, drillUnlockFor } from '../unlocks'

const completedL3 = (): Progress => ({
  ...emptyProgress(COURSE_ID, COURSE_VERSION),
  lessons: {
    'l3-points-of-sail': {
      status: 'complete',
      completedAt: 1,
      lastVisitedAt: 1,
      checkpoints: {},
    },
  },
})

describe('drill unlocks', () => {
  it('locks shipped drills until the required lesson is complete', () => {
    const progress = emptyProgress(COURSE_ID, COURSE_VERSION)
    const unlocks = deriveDrillUnlocks(DRILLS, progress)

    expect(Object.values(unlocks).every((unlock) => unlock.locked)).toBe(true)
    expect(unlocks['d-hold-close-haul'].missingLessonIds).toEqual(['l3-points-of-sail'])
  })

  it('unlocks shipped drills after lesson 3 completion', () => {
    const unlocks = deriveDrillUnlocks(DRILLS, completedL3())
    expect(Object.values(unlocks).every((unlock) => !unlock.locked)).toBe(true)
  })

  it('treats drills with no configured prerequisites as available', () => {
    const drill = { ...DRILLS[0], id: 'd-free-practice' }
    expect(drillUnlockFor(drill, emptyProgress(COURSE_ID, COURSE_VERSION))).toMatchObject({
      locked: false,
      missingLessonIds: [],
    })
  })
})
