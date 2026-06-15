import { assertValidCourse } from '../validate'
import type { Course } from '../schema'
import { lesson01 } from './lesson-01-boat-and-language'
import { lesson02 } from './lesson-02-where-is-the-wind'
import { lesson03 } from './lesson-03-points-of-sail'

/**
 * The First Tack course — the M2 slice: lessons 1–3 (terminology, wind
 * awareness, points of sail). Lessons 4–9 + capstone land in M3.
 * `assertValidCourse` runs at module load, so an invalid lesson fails fast in
 * dev/test rather than rendering broken.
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
  lessons: [lesson01, lesson02, lesson03],
})
