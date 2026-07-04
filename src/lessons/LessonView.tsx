import { useEffect, useMemo, useReducer, useRef } from 'react'
import { createReviewFeed } from '../review/feed'
import { loadReviewCards } from '../review/store'
import { loadDrillResults } from '../drills/results'
import { deriveCourseMastery, deriveLessonMasteryRows } from '../mastery/courseMap'
import { now } from './clock'
import { COURSE, COURSE_ID, COURSE_VERSION } from './content'
import { LessonPlayer } from './LessonPlayer'
import { loadProgress, progressReducer, saveProgress } from './progress'
import type { DrillRef } from './schema'
import type { TutorStrategy } from './tutor'
import { nextUnlockedLesson, unlockState } from './unlocks'
import './lessons.css'

/** Lessons in recommended order (presentation only; free navigation, no gating). */
const LESSONS = [...COURSE.lessons].sort((a, b) => a.order - b.order)

/** Flat completion view for the progress reducer's `completeLesson` action. */
const COMPLETION_VIEW = {
  id: COURSE_ID,
  version: COURSE_VERSION,
  lessons: COURSE.lessons.map((l) => ({
    id: l.id,
    checkpointIds: l.blocks.flatMap((b) => (b.kind === 'checkpoint' ? [b.checkpoint.id] : [])),
  })),
}

/**
 * The Lessons surface: a pilot-book table of contents (with completion ticks)
 * and the mounted player. Owns the progress reducer, persisting on every change.
 * Free navigation — `order` is presentation only.
 */
export default function LessonView({
  lessonId,
  onLessonChange,
  onExit,
  onLaunchDrill,
  tutor,
}: {
  lessonId: string | null
  onLessonChange: (lessonId: string | null) => void
  onExit: () => void
  onLaunchDrill: (ref: DrillRef) => void
  tutor?: TutorStrategy
}) {
  const [progress, dispatch] = useReducer(progressReducer, undefined, () =>
    loadProgress(COURSE_ID, COURSE_VERSION),
  )
  const loadedProgress = useRef(true)
  // The closed-loop feed (MCR-176): a wrong checkpoint becomes a review-card candidate.
  // Fire-and-forget — a degraded store never blocks a lesson.
  const reviewFeed = useMemo(() => createReviewFeed({ courseId: COURSE_ID }), [])
  const drillResults = useMemo(() => loadDrillResults(COURSE_ID), [])
  const reviewCards = useMemo(() => loadReviewCards(COURSE_ID), [])
  const mastery = useMemo(
    () => deriveCourseMastery({ progress, drillResults, reviewCards }),
    [drillResults, progress, reviewCards],
  )
  const progressRows = useMemo(() => deriveLessonMasteryRows(progress, mastery), [mastery, progress])
  const unlocked = useMemo(() => unlockState(LESSONS, progress), [progress])

  const current =
    lessonId && unlocked[lessonId] ? (COURSE.lessons.find((l) => l.id === lessonId) ?? null) : null

  useEffect(() => {
    if (loadedProgress.current) {
      loadedProgress.current = false
      return
    }
    saveProgress(progress)
  }, [progress])

  useEffect(() => {
    if (!current) return
    dispatch({ type: 'visitLesson', lessonId: current.id, at: now() })
  }, [current])

  const openLesson = (id: string) => {
    if (!unlocked[id]) return
    onLessonChange(id)
  }

  if (current) {
    const idx = LESSONS.findIndex((l) => l.id === current.id)
    const prev = idx > 0 ? LESSONS[idx - 1] : null
    const next = nextUnlockedLesson(LESSONS, current.id, progress)
    return (
      <div className="lessons-shell">
        <LessonPlayer
          lesson={current}
          progress={progress.lessons[current.id]}
          onAttempt={(checkpointId, attempt, miss) => {
            dispatch({ type: 'recordAttempt', lessonId: current.id, checkpointId, attempt })
            dispatch({ type: 'completeLesson', lessonId: current.id, course: COMPLETION_VIEW })
            if (!attempt.correct) {
              reviewFeed.recordCheckpointMiss({
                lessonId: current.id,
                checkpointId,
                optionId: miss?.optionId,
                misconceptionId: miss?.misconceptionId,
                at: attempt.at,
              })
            }
          }}
          onLaunchDrill={onLaunchDrill}
          onBack={() => onLessonChange(null)}
          onPrev={prev ? () => openLesson(prev.id) : undefined}
          onNext={next ? () => openLesson(next.id) : undefined}
          tutor={tutor}
        />
      </div>
    )
  }

  return (
    <div className="lessons-shell">
      <header className="lessons-header">
        <div>
          <p className="lessons-wordmark">First Tack</p>
          <p className="lessons-tagline">The ocean is the instrument. The logbook is the school.</p>
        </div>
        <button type="button" className="lessons-exit" onClick={onExit}>
          Free sail →
        </button>
      </header>
      <section className="lessons-progress-map" aria-labelledby="lessons-progress-title">
        <div className="lessons-progress-map-head">
          <h2 id="lessons-progress-title">Progress map</h2>
          <span>{mastery.skills.filter((skill) => skill.level === 'mastered').length} / {mastery.skills.length} mastered</span>
        </div>
        <ol className="lessons-progress-rows">
          {progressRows.map((row) => (
            <li key={row.lessonId} className={`lessons-progress-row is-${row.status}`}>
              <span className="lessons-progress-step">{row.order}</span>
              <span className="lessons-progress-main">
                <span className="lessons-progress-title">{row.title}</span>
                <span className="lessons-progress-meta">
                  {row.status.replace('-', ' ')} · {row.mastered} / {row.total} skills
                </span>
              </span>
              <span className="lessons-progress-bar" aria-hidden="true">
                <span style={{ width: `${row.total === 0 ? 0 : (row.mastered / row.total) * 100}%` }} />
              </span>
            </li>
          ))}
        </ol>
        <ul className="lessons-skill-map" aria-label="Mastery stages">
          {mastery.skills.map((skill) => (
            <li key={skill.subSkill} className={`lessons-skill is-${skill.stage}`}>
              <span>{skill.subSkill.replaceAll('-', ' ')}</span>
              <strong>{skill.stage}</strong>
            </li>
          ))}
        </ul>
      </section>
      <ol className="lessons-toc">
        {LESSONS.map((l) => {
          const status = progress.lessons[l.id]?.status ?? 'not-started'
          const canOpen = unlocked[l.id]
          return (
            <li key={l.id}>
              <button
                type="button"
                className={`lessons-toc-item${canOpen ? '' : ' is-locked'}`}
                disabled={!canOpen}
                onClick={() => openLesson(l.id)}
              >
                <span className="lessons-toc-num">{l.order}</span>
                <span className="lessons-toc-text">
                  <span className="lessons-toc-title">{l.title}</span>
                  {l.subtitle ? <span className="lessons-toc-sub">{l.subtitle}</span> : null}
                </span>
                {status === 'complete' ? (
                  <span className="lessons-toc-tick" aria-label="complete">
                    ✓
                  </span>
                ) : status === 'in-progress' ? (
                  <span className="lessons-toc-status">in progress</span>
                ) : !canOpen ? (
                  <span className="lessons-toc-status">locked</span>
                ) : null}
              </button>
            </li>
          )
        })}
      </ol>
    </div>
  )
}
