import { useEffect, useReducer, useRef, useState } from 'react'
import type { PointOfSail } from '../../sim'
import { scoreCheckpoint, type CheckpointScore } from '../checkpoint'
import {
  checkpointSessionReducer,
  initialSession,
} from '../checkpointSession'
import { now } from '../clock'
import { createTutorContext, matchMisconception, requestTutorMove, scriptedTutor, type TutorStrategy } from '../tutor'
import type { Checkpoint, CheckpointAttempt, CheckpointQuestion, OptionId } from '../schema'

/**
 * Non-persisted context for a WRONG checkpoint attempt, raised alongside the attempt so the
 * owner (LessonView) can feed a review-card candidate (MCR-176). The misconception is derived
 * from the answer here — it lives only on the transient TutorMove otherwise — and is NOT added
 * to the persisted CheckpointAttempt (PROGRESS_VERSION stays 1).
 */
export interface CheckpointMissContext {
  readonly optionId?: OptionId
  readonly misconceptionId?: string
}

/** Band chips for a point-of-sail question. Labels are display-only; scoring derives the answer from the sim. */
const POS_BANDS: ReadonlyArray<{ id: PointOfSail; label: string }> = [
  { id: 'no-go', label: 'No-go zone' },
  { id: 'close-hauled', label: 'Close-hauled' },
  { id: 'close-reach', label: 'Close reach' },
  { id: 'beam-reach', label: 'Beam reach' },
  { id: 'broad-reach', label: 'Broad reach' },
  { id: 'run', label: 'Running' },
]

/** The coach line shown if the tutor strategy errors or times out — the panel never hangs. */
const TUTOR_FALLBACK = 'Let me think about that one — take another look and try again.'
const TUTOR_TIMEOUT_MS = 8000

function Choices({
  options,
  selected,
  disabled,
  onSelect,
}: {
  options: ReadonlyArray<{ id: string; label: React.ReactNode }>
  selected: string | null
  disabled?: boolean
  onSelect: (id: string) => void
}) {
  return (
    <ul className="lesson-choices">
      {options.map((o) => (
        <li key={o.id}>
          <button
            type="button"
            className={`lesson-choice${selected === o.id ? ' is-selected' : ''}`}
            aria-pressed={selected === o.id}
            disabled={disabled}
            onClick={() => onSelect(o.id)}
          >
            {o.label}
          </button>
        </li>
      ))}
    </ul>
  )
}

function Affordance({
  question,
  selected,
  disabled,
  onSelect,
}: {
  question: CheckpointQuestion
  selected: string | null
  disabled?: boolean
  onSelect: (id: string) => void
}) {
  switch (question.kind) {
    case 'multiple-choice':
    case 'identify':
      return <Choices options={question.options} selected={selected} disabled={disabled} onSelect={onSelect} />
    case 'point-of-sail':
      // No wheel here — the wheel labels the band, which would give away the
      // answer. The scenario lives in the authored prompt; the band is scored
      // against the sim classifier (KTD-3). The teaching wheel is its own block.
      return <Choices options={POS_BANDS} selected={selected} disabled={disabled} onSelect={onSelect} />
    default:
      // Safe fallback: a future question kind must not crash v1.
      return <p className="lesson-checkpoint-unsupported">This question type isn’t available yet.</p>
  }
}

/** The display label for a chosen option/band, echoed back in the coach panel. */
function labelFor(question: CheckpointQuestion, id: string | null): React.ReactNode {
  if (id === null) return null
  if (question.kind === 'point-of-sail') return POS_BANDS.find((b) => b.id === id)?.label ?? id
  return question.options.find((o) => o.id === id)?.label ?? id
}

const answerOf = (question: CheckpointQuestion, selected: string) =>
  question.kind === 'point-of-sail' ? { band: selected } : { optionId: selected }

/** Derive the review miss-context for a wrong answer: its option id (option questions) + matched misconception. */
function checkpointMiss(
  checkpoint: Checkpoint,
  q: CheckpointQuestion,
  selectedId: string | undefined,
): CheckpointMissContext | undefined {
  if (selectedId == null) return undefined
  const answer = answerOf(q, selectedId)
  return {
    optionId: q.kind === 'point-of-sail' ? undefined : selectedId,
    misconceptionId: matchMisconception(checkpoint, answer)?.id,
  }
}

/**
 * The Socratic tutor checkpoint: a wrong answer climbs a pump → hint → prompt →
 * tell ladder rendered as a calm coach exchange. Ladder/floor/anti-bottom-out
 * logic lives in the pure `checkpointSessionReducer`; this shell only scores,
 * awaits the (async, pluggable) tutor strategy, and dispatches. A correct pick
 * locks the checkpoint; the answer is revealed only at the tell rung.
 */
function TutorCheckpoint({
  checkpoint,
  onAttempt,
  tutor,
}: {
  checkpoint: Checkpoint
  onAttempt: (attempt: CheckpointAttempt, miss?: CheckpointMissContext) => void
  tutor: TutorStrategy
}) {
  const [state, dispatch] = useReducer(checkpointSessionReducer, undefined, initialSession)
  const q = checkpoint.question

  // Stable handle to the latest onAttempt + a liveness flag for stale-resolve safety.
  const onAttemptRef = useRef(onAttempt)
  useEffect(() => {
    onAttemptRef.current = onAttempt
  })
  const aliveRef = useRef(true)
  const reqRef = useRef(0)
  const abortRef = useRef<AbortController | null>(null)
  // Set on mount as well as cleared on unmount — StrictMode runs setup→cleanup→setup,
  // so clearing alone would leave the flag false on the second mount and drop every
  // tutor resolve. Mounting restores it to true.
  useEffect(() => {
    aliveRef.current = true
    return () => {
      aliveRef.current = false
      abortRef.current?.abort()
    }
  }, [])

  // Persist each pending attempt exactly once (the reducer creates a fresh
  // pendingAttempt object per submit; we record it, then clear it).
  useEffect(() => {
    const pending = state.pendingAttempt
    if (!pending) return
    const miss = pending.correct ? undefined : checkpointMiss(checkpoint, q, pending.selectedId)
    onAttemptRef.current(
      {
        selectedId: pending.selectedId,
        correctAtTime: pending.correctAnswer,
        correct: pending.correct,
        at: now(),
        tutorRung: pending.tutorRung,
      },
      miss,
    )
    dispatch({ type: 'attemptRecorded' })
  }, [state.pendingAttempt])

  const submit = async () => {
    if (state.selected === null || state.status === 'locked' || state.status === 'awaitingTutor') return
    const answer = answerOf(q, state.selected)
    const score = scoreCheckpoint(q, answer)
    // Compute the post-submit turn the same way the reducer will, so the tutor
    // is asked with the rung it is about to show.
    const next = checkpointSessionReducer(state, { type: 'submit', score })
    dispatch({ type: 'submit', score })
    if (score.correct) return

    const req = ++reqRef.current
    abortRef.current?.abort()
    const controller = new AbortController()
    abortRef.current = controller
    try {
      const move = await requestTutorMove(
        tutor,
        createTutorContext({ checkpoint, answer, score, turn: next.turn }),
        { signal: controller.signal, timeoutMs: TUTOR_TIMEOUT_MS },
      )
      if (aliveRef.current && req === reqRef.current) dispatch({ type: 'tutorMoveResolved', move })
    } catch {
      if (aliveRef.current && req === reqRef.current) dispatch({ type: 'tutorMoveFailed', text: TUTOR_FALLBACK })
    } finally {
      if (req === reqRef.current) abortRef.current = null
    }
  }

  const locked = state.status === 'locked'
  // Anti-bottom-out: can't re-Check the identical wrong selection, and can't Check mid-think.
  const checkDisabled =
    state.selected === null || state.status === 'awaitingTutor' || state.selected === state.lastWrongSelected

  return (
    <div className="lesson-checkpoint">
      <div className="lesson-checkpoint-prompt">{checkpoint.prompt}</div>
      <Affordance
        question={q}
        selected={state.selected}
        disabled={locked || state.status === 'awaitingTutor'}
        onSelect={(id) => dispatch({ type: 'select', id })}
      />

      {state.status === 'awaitingTutor' ? (
        <p className="lesson-tutor-thinking" role="status">
          Thinking…
        </p>
      ) : null}

      {state.status === 'showingMove' && state.move ? (
        <div className={`lesson-tutor lesson-tutor-${state.move.rung}`} role="status">
          {state.lastWrongSelected !== null ? (
            <p className="lesson-tutor-echo">
              You chose <strong>{labelFor(q, state.lastWrongSelected)}</strong>.
            </p>
          ) : null}
          <p className="lesson-tutor-text">{state.move.text}</p>
        </div>
      ) : null}

      {locked ? (
        <div className="lesson-verdict is-starboard" role="status">
          <span className="lesson-verdict-stamp">Starboard</span>
        </div>
      ) : (
        <button type="button" className="lesson-checkpoint-submit" disabled={checkDisabled} onClick={submit}>
          {state.status === 'awaitingTutor' ? 'Checking…' : 'Check'}
        </button>
      )}
    </div>
  )
}

/**
 * The original single-shot checkpoint: Check, immediate Starboard/Port verdict,
 * retry on a wrong answer. Used for checkpoints that carry no authored tutor
 * ladder (R7 — graceful fallback).
 */
function SingleShotCheckpoint({
  checkpoint,
  onAttempt,
}: {
  checkpoint: Checkpoint
  onAttempt: (attempt: CheckpointAttempt, miss?: CheckpointMissContext) => void
}) {
  const [selected, setSelected] = useState<string | null>(null)
  const [score, setScore] = useState<CheckpointScore | null>(null)
  const q = checkpoint.question
  const locked = score?.correct === true

  const submit = () => {
    if (selected === null || locked) return
    const result = scoreCheckpoint(q, answerOf(q, selected))
    setScore(result)
    const miss = result.correct ? undefined : checkpointMiss(checkpoint, q, selected)
    onAttempt(
      { selectedId: selected, correctAtTime: result.correctAnswer, correct: result.correct, at: now() },
      miss,
    )
  }

  const retry = () => {
    setScore(null)
    setSelected(null)
  }

  return (
    <div className="lesson-checkpoint">
      <div className="lesson-checkpoint-prompt">{checkpoint.prompt}</div>
      <Affordance question={q} selected={selected} onSelect={(id) => !locked && setSelected(id)} />

      {score === null ? (
        <button type="button" className="lesson-checkpoint-submit" disabled={selected === null} onClick={submit}>
          Check
        </button>
      ) : (
        <div className={`lesson-verdict ${score.correct ? 'is-starboard' : 'is-port'}`} role="status">
          <span className="lesson-verdict-stamp">{score.correct ? 'Starboard' : 'Port'}</span>
          {score.correct ? null : (
            <button type="button" className="lesson-checkpoint-retry" onClick={retry}>
              Not quite — try again
            </button>
          )}
        </div>
      )}
    </div>
  )
}

/**
 * A knowledge check. Checkpoints with an authored `tutor` ladder get the Socratic
 * coach exchange (pluggable strategy, default `scriptedTutor`); the rest keep the
 * single-shot Check/retry. The `tutor` prop is the seam MCR-181's live LLM injects
 * through with no change to this component.
 */
export function CheckpointBlock({
  checkpoint,
  onAttempt,
  tutor = scriptedTutor,
}: {
  checkpoint: Checkpoint
  onAttempt: (attempt: CheckpointAttempt, miss?: CheckpointMissContext) => void
  tutor?: TutorStrategy
}) {
  return checkpoint.tutor ? (
    <TutorCheckpoint checkpoint={checkpoint} onAttempt={onAttempt} tutor={tutor} />
  ) : (
    <SingleShotCheckpoint checkpoint={checkpoint} onAttempt={onAttempt} />
  )
}
