import { assertValidCourse } from '../validate'
import type { Course } from '../schema'
import { lesson01 } from './lesson-01-boat-and-language'

/**
 * The First Tack course. Lessons 2–3 are appended in U7; the engine + lesson 1
 * land first (vertical slice). `assertValidCourse` runs at module load, so an
 * invalid lesson fails fast in dev/test rather than rendering broken.
 *
 * COURSE_ID / COURSE_VERSION namespace the persisted progress store
 * (`first-tack:progress:${COURSE_ID}`). Bump COURSE_VERSION when lesson ids
 * change in a way that should reset/migrate progress.
 */
export const COURSE_ID = 'first-tack-v1'
export const COURSE_VERSION = 1

export const COURSE: Course = assertValidCourse({
  id: COURSE_ID,
  version: COURSE_VERSION,
  lessons: [lesson01],
})
