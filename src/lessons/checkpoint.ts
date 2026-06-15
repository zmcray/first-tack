import { pointOfSail } from '../sim'
import type { CheckpointQuestion } from './schema'

/**
 * Checkpoint scoring — pure, no DOM, no React. The single source of truth for
 * whether a learner's answer is correct, kept consistent with the boat the sim
 * draws (KTD-3): point-of-sail bands are DERIVED via `pointOfSail` from the sim,
 * never an authored degree table. multiple-choice / identify compare STABLE
 * option ids (KTD-4), never an array index, so reordering options can't change
 * scoring or any saved answer.
 *
 * Consumed by U4's CheckpointBlock and U7's content tests.
 */

/** A learner's submitted answer. `optionId` for choice kinds, `band` for point-of-sail. */
export interface CheckpointAnswer {
  readonly optionId?: string
  readonly band?: string
}

export interface CheckpointScore {
  readonly correct: boolean
  /** The canonical correct answer: an option id, or the sim-derived band. */
  readonly correctAnswer: string
}

/** Exhaustiveness guard — a new question kind makes this fail to compile. */
const assertNever = (x: never): never => {
  throw new Error(`Unhandled checkpoint question kind: ${JSON.stringify(x)}`)
}

export const scoreCheckpoint = (
  question: CheckpointQuestion,
  answer: CheckpointAnswer,
): CheckpointScore => {
  switch (question.kind) {
    case 'multiple-choice':
    case 'identify': {
      const correctAnswer = question.answerId
      return { correct: answer.optionId === correctAnswer, correctAnswer }
    }
    case 'point-of-sail': {
      // Derive the band from the sim — never a hardcoded threshold. Strict `<`
      // in pointOfSail means exactly NO_GO_HALF_ANGLE_RAD is close-hauled.
      const correctAnswer = pointOfSail(question.windRad)
      return { correct: answer.band === correctAnswer, correctAnswer }
    }
    default:
      return assertNever(question)
  }
}
