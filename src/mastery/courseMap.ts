import { COURSE, COURSE_ID } from '../lessons/content'
import type { Course, Lesson, LessonId, Progress, SubSkillId } from '../lessons/schema'
import { emptyDrillResults, type DrillResults } from '../drills/results'
import { emptyReviewCards, type ReviewCards } from '../review/store'
import { deriveMastery, type MasteryInput, type MasterySummary } from './model'

export const COURSE_CHECKPOINT_SKILLS: Readonly<Record<string, SubSkillId>> = {
  'l1-cp-halyard': 'boat-tour',
  'l1-cp-windward': 'find-the-wind',
  'l1-cp-presail': 'boat-tour',
  'l2-cp-beam': 'find-the-wind',
  'l2-cp-telltale': 'find-the-wind',
  'l3-cp-close-hauled': 'hold-close-hauled',
  'l3-cp-beam': 'points-of-sail-ladder',
  'l3-cp-nogo': 'escape-irons',
  'l3-cp-tack': 'tack-through-gate',
}

export const COURSE_MISCONCEPTION_SKILLS: Readonly<Record<string, SubSkillId>> = {
  'l1-m-standing': 'boat-tour',
  'l1-m-windward': 'find-the-wind',
  'l2-m-apparent': 'find-the-wind',
  'l3-m-nogo': 'escape-irons',
  'l3-m-tack': 'tack-through-gate',
}

export interface CourseMasteryInput {
  readonly progress: Progress
  readonly drillResults?: DrillResults
  readonly reviewCards?: ReviewCards
}

export interface LessonMasteryRow {
  readonly lessonId: LessonId
  readonly order: number
  readonly title: string
  readonly status: 'not-started' | 'in-progress' | 'complete'
  readonly skills: readonly SubSkillId[]
  readonly mastered: number
  readonly total: number
}

const unique = <T>(items: readonly T[]): readonly T[] => [...new Set(items)]

export function deriveCourseMastery(input: CourseMasteryInput): MasterySummary {
  return deriveMastery({
    progress: input.progress,
    drillResults: input.drillResults ?? emptyDrillResults(COURSE_ID),
    reviewCards: input.reviewCards ?? emptyReviewCards(COURSE_ID),
    checkpointSkills: COURSE_CHECKPOINT_SKILLS,
    misconceptionSkills: COURSE_MISCONCEPTION_SKILLS,
  } satisfies MasteryInput)
}

export function lessonSkillIds(lesson: Lesson): readonly SubSkillId[] {
  return unique(
    lesson.blocks.flatMap((block) => {
      if (block.kind === 'checkpoint') {
        const skill = COURSE_CHECKPOINT_SKILLS[block.checkpoint.id]
        return skill ? [skill] : []
      }
      if (block.kind === 'drill') return [block.drill.subSkill]
      return []
    }),
  )
}

export function deriveLessonMasteryRows(
  progress: Progress,
  mastery: MasterySummary,
  course: Course = COURSE,
): readonly LessonMasteryRow[] {
  return [...course.lessons]
    .sort((a, b) => a.order - b.order)
    .map((lesson) => {
      const skills = lessonSkillIds(lesson)
      const mastered = skills.filter((skill) => mastery.bySkill[skill]?.level === 'mastered').length
      return {
        lessonId: lesson.id,
        order: lesson.order,
        title: lesson.title,
        status: progress.lessons[lesson.id]?.status ?? 'not-started',
        skills,
        mastered,
        total: skills.length,
      }
    })
}
