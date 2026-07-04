import type { Lesson, LessonId, Progress } from './schema'

export function isLessonComplete(progress: Progress, lessonId: LessonId): boolean {
  return progress.lessons[lessonId]?.status === 'complete'
}

export function isLessonUnlocked(lesson: Lesson, progress: Progress): boolean {
  return (lesson.requires ?? []).every((lessonId) => isLessonComplete(progress, lessonId))
}

export function unlockState(lessons: readonly Lesson[], progress: Progress): Record<LessonId, boolean> {
  return Object.fromEntries(lessons.map((lesson) => [lesson.id, isLessonUnlocked(lesson, progress)]))
}

export function nextUnlockedLesson(
  lessons: readonly Lesson[],
  currentLessonId: LessonId,
  progress: Progress,
): Lesson | null {
  const idx = lessons.findIndex((lesson) => lesson.id === currentLessonId)
  if (idx < 0) return null
  return lessons.slice(idx + 1).find((lesson) => isLessonUnlocked(lesson, progress)) ?? null
}
