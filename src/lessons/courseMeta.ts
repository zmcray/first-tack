/**
 * Course identity constants, split out of the content barrel so entry-path
 * modules (SimCanvas, DrillRunner) can namespace persisted stores without
 * dragging every lesson's prose — and the load-time course validation — into
 * the free-sail entry chunk.
 *
 * COURSE_ID / COURSE_VERSION namespace the persisted progress store
 * (`first-tack:progress:${COURSE_ID}`). Bump COURSE_VERSION when lesson ids
 * change in a way that should reset/migrate progress. Drills share the same
 * namespace so a learner's drills + lessons live together.
 */
export const COURSE_ID = 'first-tack-v1'
export const COURSE_VERSION = 1
