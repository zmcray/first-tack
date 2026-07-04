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
 * COURSE_ID / COURSE_VERSION live in `../courseMeta` (re-exported here) so
 * entry-path modules can import them without pulling this barrel — and its
 * load-time validation — into the free-sail chunk.
 */
export { COURSE_ID, COURSE_VERSION } from '../courseMeta'
import { COURSE_ID, COURSE_VERSION } from '../courseMeta'

export const COURSE: Course = assertValidCourse({
  id: COURSE_ID,
  version: COURSE_VERSION,
  lessons: [lesson01, lesson02, lesson03],
})
