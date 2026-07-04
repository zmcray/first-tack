import { describe, expect, it } from 'vitest'
import { emptyProgress } from '../../lessons/progress'
import type { CheckpointAttempt, LessonProgress, Progress } from '../../lessons/schema'
import { COURSE, COURSE_ID, COURSE_VERSION } from '../../lessons/content'
import { deriveCourseMastery, deriveLessonMasteryRows, lessonSkillIds } from '../courseMap'

const attempt = (correct = true): CheckpointAttempt => ({
  selectedId: 'answer',
  correctAtTime: 'answer',
  correct,
  at: 1,
})

const completeLesson = (checkpointIds: readonly string[]): LessonProgress => ({
  status: 'complete',
  completedAt: 1,
  lastVisitedAt: 1,
  checkpoints: Object.fromEntries(checkpointIds.map((id) => [id, { attempts: [attempt()] }])),
})

const progressWithLesson = (lessonId: string, checkpointIds: readonly string[]): Progress => ({
  ...emptyProgress(COURSE_ID, COURSE_VERSION),
  lessons: {
    [lessonId]: completeLesson(checkpointIds),
  },
})

describe('course mastery map', () => {
  it('maps every shipped checkpoint to a mastery sub-skill without unmapped evidence', () => {
    const progress: Progress = {
      ...emptyProgress(COURSE_ID, COURSE_VERSION),
      lessons: Object.fromEntries(
        COURSE.lessons.map((lesson) => [
          lesson.id,
          completeLesson(
            lesson.blocks.flatMap((block) => (block.kind === 'checkpoint' ? [block.checkpoint.id] : [])),
          ),
        ]),
      ),
    }

    const mastery = deriveCourseMastery({ progress })
    expect(mastery.unmapped.checkpoints).toEqual([])
    expect(mastery.bySkill['boat-tour']?.level).toBe('mastered')
    expect(mastery.bySkill['find-the-wind']?.level).toBe('mastered')
    expect(mastery.bySkill['tack-through-gate']?.level).toBe('mastered')
  })

  it('derives lesson progress-map rows from lesson status and mastery evidence', () => {
    const progress = progressWithLesson('l1-boat-and-language', [
      'l1-cp-halyard',
      'l1-cp-windward',
      'l1-cp-presail',
    ])
    const rows = deriveLessonMasteryRows(progress, deriveCourseMastery({ progress }))
    const first = rows.find((row) => row.lessonId === 'l1-boat-and-language')
    const third = rows.find((row) => row.lessonId === 'l3-points-of-sail')

    expect(first).toMatchObject({ status: 'complete', mastered: 2, total: 2 })
    expect(third).toMatchObject({ status: 'not-started', mastered: 0 })
  })

  it('keeps lesson skill ids stable and deduped for progress-map display', () => {
    const lesson = COURSE.lessons.find((l) => l.id === 'l3-points-of-sail')!
    expect(lessonSkillIds(lesson)).toEqual([
      'hold-close-hauled',
      'points-of-sail-ladder',
      'escape-irons',
      'tack-through-gate',
    ])
  })
})
