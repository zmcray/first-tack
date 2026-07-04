import { useEffect, useMemo, useReducer, useRef } from 'react'
import { createReviewFeed } from '../review/feed'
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
