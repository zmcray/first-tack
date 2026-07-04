import type { Drill } from './schema'
import type { LessonId, Progress } from '../lessons/schema'

export const DRILL_REQUIRED_LESSONS: Readonly<Record<string, readonly LessonId[]>> = {
  'd-hold-close-haul': ['l3-points-of-sail'],
  'd-tack-through-gate': ['l3-points-of-sail'],
  'd-jibe-through-gate': ['l3-points-of-sail'],
}

export interface DrillUnlock {
  readonly drillId: string
  readonly locked: boolean
  readonly requiredLessonIds: readonly LessonId[]
  readonly missingLessonIds: readonly LessonId[]
}

export function isLessonComplete(progress: Progress, lessonId: LessonId): boolean {
  return progress.lessons[lessonId]?.status === 'complete'
}

export function drillUnlockFor(drill: Drill, progress: Progress): DrillUnlock {
  const requiredLessonIds = DRILL_REQUIRED_LESSONS[drill.id] ?? []
  const missingLessonIds = requiredLessonIds.filter((lessonId) => !isLessonComplete(progress, lessonId))
  return {
    drillId: drill.id,
    locked: missingLessonIds.length > 0,
    requiredLessonIds,
    missingLessonIds,
  }
}

export function deriveDrillUnlocks(
  drills: readonly Drill[],
  progress: Progress,
): Readonly<Record<string, DrillUnlock>> {
  return Object.fromEntries(drills.map((drill) => [drill.id, drillUnlockFor(drill, progress)]))
}
