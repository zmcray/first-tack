import { useState } from 'react'
import type { PointOfSail } from '../../sim'
import { scoreCheckpoint, type CheckpointScore } from '../checkpoint'
import { now } from '../clock'
import type { Checkpoint, CheckpointAttempt, CheckpointQuestion } from '../schema'

/** Band chips for a point-of-sail question. Labels are display-only; scoring derives the answer from the sim. */
const POS_BANDS: ReadonlyArray<{ id: PointOfSail; label: string }> = [
  { id: 'no-go', label: 'No-go zone' },
  { id: 'close-hauled', label: 'Close-hauled' },
  { id: 'close-reach', label: 'Close reach' },
  { id: 'beam-reach', label: 'Beam reach' },
  { id: 'broad-reach', label: 'Broad reach' },
  { id: 'run', label: 'Running' },
]

function Choices({
  options,
  selected,
  onSelect,
}: {
  options: ReadonlyArray<{ id: string; label: React.ReactNode }>
  selected: string | null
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
  onSelect,
}: {
  question: CheckpointQuestion
  selected: string | null
  onSelect: (id: string) => void
}) {
  switch (question.kind) {
    case 'multiple-choice':
    case 'identify':
      return <Choices options={question.options} selected={selected} onSelect={onSelect} />
    case 'point-of-sail':
      // No wheel here — the wheel labels the band, which would give away the
      // answer. The scenario lives in the authored prompt; the band is scored
      // against the sim classifier (KTD-3). The teaching wheel is its own block.
      return <Choices options={POS_BANDS} selected={selected} onSelect={onSelect} />
    default:
      // Safe fallback: a future EMT/tutor question kind (MCR-174) must not crash v1.
      return <p className="lesson-checkpoint-unsupported">This question type isn’t available yet.</p>
  }
}

/**
 * A knowledge check with immediate feedback. Answers compare by stable option id
 * (or, for point-of-sail, by band derived from the sim). On submit it records an
 * attempt via `onAttempt`; a wrong answer can be retried (the lesson is only
 * complete once every checkpoint has a correct attempt).
 */
export function CheckpointBlock({
  checkpoint,
  onAttempt,
}: {
  checkpoint: Checkpoint
  onAttempt: (attempt: CheckpointAttempt) => void
}) {
  const [selected, setSelected] = useState<string | null>(null)
  const [score, setScore] = useState<CheckpointScore | null>(null)
  const q = checkpoint.question
  const locked = score?.correct === true

  const submit = () => {
    if (selected === null || locked) return
    const answer = q.kind === 'point-of-sail' ? { band: selected } : { optionId: selected }
    const result = scoreCheckpoint(q, answer)
    setScore(result)
    onAttempt({ selectedId: selected, correctAtTime: result.correctAnswer, correct: result.correct, at: now() })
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
