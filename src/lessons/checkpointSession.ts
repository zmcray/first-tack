import type { CheckpointScore } from './checkpoint'
import { rungForTurn, TUTOR_RUNGS, type TutorMove } from './tutor'
import type { OptionId, TutorRung } from './schema'

/**
 * The checkpoint interaction state machine — pure, no DOM, no async. It owns the
 * Socratic ladder (when a rung advances, the floor, the anti-bottom-out rule) and
 * computes the `tutorRung` to stamp on each recorded attempt. `CheckpointBlock` is
 * the thin shell that scores, awaits the (async) tutor, and dispatches actions;
 * this reducer carries everything testable WITHOUT jsdom, mirroring `progressReducer`.
 *
 * Scoring is INJECTED via the `submit` action — the reducer never calls
 * `scoreCheckpoint`, so correctness stays solely the checkpoint scorer's job.
 */

export type SessionStatus = 'answering' | 'awaitingTutor' | 'showingMove' | 'locked'

/** The attempt the component should persist for the latest submit (or null when none pending). */
export interface PendingAttempt {
  readonly selectedId: OptionId
  readonly correct: boolean
  readonly correctAnswer: string
  readonly tutorRung?: TutorRung
}

export interface CheckpointSessionState {
  readonly selected: string | null
  readonly status: SessionStatus
  /** Wrong attempts that advanced the ladder; drives the rung. */
  readonly turn: number
  /** The previous wrong selection — re-submitting it must not climb (anti-bottom-out). */
  readonly lastWrongSelected: string | null
  readonly move: TutorMove | null
  readonly pendingAttempt: PendingAttempt | null
}

export type CheckpointSessionAction =
  | { type: 'select'; id: string }
  | { type: 'submit'; score: CheckpointScore }
  | { type: 'attemptRecorded' }
  | { type: 'tutorMoveResolved'; move: TutorMove }
  | { type: 'tutorMoveFailed'; text: string }

export const initialSession = (): CheckpointSessionState => ({
  selected: null,
  status: 'answering',
  turn: 0,
  lastWrongSelected: null,
  move: null,
  pendingAttempt: null,
})

/** The deepest rung reached for a given wrong-attempt count (0 wrongs → no rung). */
function deepestRung(wrongCount: number): TutorRung | undefined {
  return wrongCount <= 0 ? undefined : rungForTurn(wrongCount)
}

export function checkpointSessionReducer(
  state: CheckpointSessionState,
  action: CheckpointSessionAction,
): CheckpointSessionState {
  switch (action.type) {
    case 'select':
      // Locked rejects all; awaitingTutor freezes the selection the tutor was asked
      // about (the component disables the chips, but the reducer self-enforces too).
      if (state.status === 'locked' || state.status === 'awaitingTutor' || state.selected === action.id) {
        return state
      }
      return { ...state, selected: action.id }

    case 'submit': {
      const selected = state.selected
      // Reject a submit with no selection, after lock, or while a tutor move is in
      // flight — the last guard stops a fast double-Check from recording a duplicate
      // attempt and firing a second (for MCR-181, networked) tutor call.
      if (selected === null || state.status === 'locked' || state.status === 'awaitingTutor') return state
      const { score } = action

      if (score.correct) {
        return {
          ...state,
          status: 'locked',
          move: null,
          pendingAttempt: {
            selectedId: selected,
            correct: true,
            correctAnswer: score.correctAnswer,
            tutorRung: deepestRung(state.turn),
          },
        }
      }

      // Wrong: climb only when the selection changed from the last wrong one.
      const advance = selected !== state.lastWrongSelected
      const turn = advance ? Math.min(state.turn + 1, TUTOR_RUNGS.length) : state.turn
      return {
        ...state,
        status: 'awaitingTutor',
        turn,
        lastWrongSelected: selected,
        move: null,
        pendingAttempt: {
          selectedId: selected,
          correct: false,
          correctAnswer: score.correctAnswer,
          tutorRung: deepestRung(turn),
        },
      }
    }

    case 'attemptRecorded':
      return state.pendingAttempt === null ? state : { ...state, pendingAttempt: null }

    case 'tutorMoveResolved':
      if (state.status !== 'awaitingTutor') return state
      return { ...state, status: 'showingMove', move: action.move }

    case 'tutorMoveFailed': {
      if (state.status !== 'awaitingTutor') return state
      const rung = rungForTurn(state.turn)
      return { ...state, status: 'showingMove', move: { rung, text: action.text, isFloor: rung === 'tell' } }
    }

    default:
      return state
  }
}
