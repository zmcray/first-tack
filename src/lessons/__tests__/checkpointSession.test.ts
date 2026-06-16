import { describe, expect, it } from 'vitest'
import type { CheckpointScore } from '../checkpoint'
import {
  checkpointSessionReducer,
  initialSession,
  type CheckpointSessionState,
} from '../checkpointSession'
import type { TutorMove } from '../tutor'

const wrong: CheckpointScore = { correct: false, correctAnswer: 'halyard' }
const right: CheckpointScore = { correct: true, correctAnswer: 'halyard' }
const move = (over: Partial<TutorMove> = {}): TutorMove => ({ rung: 'hint', text: 'h', isFloor: false, ...over })

/** Select an option then submit a score (no tutor resolve — leaves status awaitingTutor on a wrong answer). */
const submit = (state: CheckpointSessionState, id: string, score: CheckpointScore) =>
  checkpointSessionReducer(checkpointSessionReducer(state, { type: 'select', id }), { type: 'submit', score })

/** A full wrong cycle: select a (changed) wrong option, submit, and resolve the move —
 * returns the showingMove state ready for the next pick (mirrors the component flow). */
const climbWrong = (state: CheckpointSessionState, id: string) =>
  checkpointSessionReducer(submit(state, id, wrong), { type: 'tutorMoveResolved', move: move() })

describe('checkpointSessionReducer', () => {
  it('locks on a correct first submit with no tutorRung (no help needed)', () => {
    const s = submit(initialSession(), 'halyard', right)
    expect(s.status).toBe('locked')
    expect(s.pendingAttempt).toMatchObject({ correct: true, selectedId: 'halyard', tutorRung: undefined })
  })

  it('a wrong submit advances to turn 1 and awaits the tutor', () => {
    const s = submit(initialSession(), 'sheet', wrong)
    expect(s.status).toBe('awaitingTutor')
    expect(s.turn).toBe(1)
    expect(s.lastWrongSelected).toBe('sheet')
    expect(s.pendingAttempt).toMatchObject({ correct: false, tutorRung: 'pump' })
  })

  it('tutorMoveResolved shows the move', () => {
    const awaiting = submit(initialSession(), 'sheet', wrong)
    const shown = checkpointSessionReducer(awaiting, { type: 'tutorMoveResolved', move: move({ text: 'pump?' }) })
    expect(shown.status).toBe('showingMove')
    expect(shown.move?.text).toBe('pump?')
  })

  it('rejects a second submit while a tutor move is in flight (no duplicate attempt)', () => {
    const awaiting = submit(initialSession(), 'sheet', wrong)
    const again = checkpointSessionReducer(awaiting, { type: 'submit', score: wrong })
    expect(again).toBe(awaiting)
  })

  it('rejects a selection change while a tutor move is in flight', () => {
    const awaiting = submit(initialSession(), 'sheet', wrong)
    const after = checkpointSessionReducer(awaiting, { type: 'select', id: 'shroud' })
    expect(after).toBe(awaiting)
  })

  it('re-submitting the identical wrong selection does NOT advance the rung (anti-bottom-out)', () => {
    const showing = climbWrong(initialSession(), 'sheet') // turn 1, showingMove, selected 'sheet'
    const again = checkpointSessionReducer(showing, { type: 'submit', score: wrong })
    expect(again.turn).toBe(1)
  })

  it('a CHANGED wrong selection advances the rung', () => {
    const t1 = climbWrong(initialSession(), 'sheet')
    const t2 = submit(t1, 'shroud', wrong)
    expect(t2.turn).toBe(2)
    expect(t2.pendingAttempt).toMatchObject({ tutorRung: 'hint' })
  })

  it('climbs to turn 4 (tell) over changed wrong picks and never exceeds 4', () => {
    let s = climbWrong(initialSession(), 'a') // turn 1
    s = climbWrong(s, 'b') // turn 2
    s = climbWrong(s, 'c') // turn 3
    s = submit(s, 'd', wrong) // turn 4
    expect(s.turn).toBe(4)
    expect(s.pendingAttempt).toMatchObject({ tutorRung: 'tell' })
    s = climbWrong(s, 'e') // still 4
    expect(s.turn).toBe(4)
  })

  it('alternating two wrong options (A,B,A,B) advances each changed pick (within the 4-turn cap)', () => {
    let s = climbWrong(initialSession(), 'a') // turn 1
    s = climbWrong(s, 'b') // turn 2 (changed)
    s = climbWrong(s, 'a') // turn 3 (changed from 'b')
    expect(s.turn).toBe(3)
  })

  it('a correct answer after reaching the prompt rung records tutorRung "prompt"', () => {
    let s = climbWrong(initialSession(), 'a') // turn 1 (pump)
    s = climbWrong(s, 'b') // turn 2 (hint)
    s = climbWrong(s, 'c') // turn 3 (prompt)
    const locked = submit(s, 'halyard', right)
    expect(locked.status).toBe('locked')
    expect(locked.pendingAttempt).toMatchObject({ correct: true, tutorRung: 'prompt' })
  })

  it('tutorMoveFailed surfaces a fallback move so the panel never hangs', () => {
    const awaiting = submit(initialSession(), 'sheet', wrong)
    const failed = checkpointSessionReducer(awaiting, { type: 'tutorMoveFailed', text: 'Let us look again.' })
    expect(failed.status).toBe('showingMove')
    expect(failed.move?.text).toBe('Let us look again.')
    expect(failed.move?.isFloor).toBe(false)
  })

  it('tutorMoveFailed at the tell rung marks the move as the floor', () => {
    let s = climbWrong(initialSession(), 'a') // turn 1
    s = climbWrong(s, 'b') // turn 2
    s = climbWrong(s, 'c') // turn 3
    s = submit(s, 'd', wrong) // turn 4 (tell), awaitingTutor
    const failed = checkpointSessionReducer(s, { type: 'tutorMoveFailed', text: 'fallback' })
    expect(failed.move?.rung).toBe('tell')
    expect(failed.move?.isFloor).toBe(true)
  })

  it('ignores a stale tutorMoveResolved that arrives when not awaiting (already showing)', () => {
    const showing = climbWrong(initialSession(), 'sheet')
    const stale = checkpointSessionReducer(showing, { type: 'tutorMoveResolved', move: move({ text: 'stale' }) })
    expect(stale).toBe(showing)
  })

  it('ignores tutorMoveFailed once locked', () => {
    const locked = submit(initialSession(), 'halyard', right)
    const after = checkpointSessionReducer(locked, { type: 'tutorMoveFailed', text: 'x' })
    expect(after).toBe(locked)
  })

  it('attemptRecorded clears the pending attempt, and is a no-op when already clear', () => {
    const s = submit(initialSession(), 'sheet', wrong)
    expect(s.pendingAttempt).not.toBeNull()
    const cleared = checkpointSessionReducer(s, { type: 'attemptRecorded' })
    expect(cleared.pendingAttempt).toBeNull()
    const again = checkpointSessionReducer(cleared, { type: 'attemptRecorded' })
    expect(again).toBe(cleared)
  })

  it('selecting the already-selected id is a no-op', () => {
    const selected = checkpointSessionReducer(initialSession(), { type: 'select', id: 'sheet' })
    const again = checkpointSessionReducer(selected, { type: 'select', id: 'sheet' })
    expect(again).toBe(selected)
  })

  it('a submit with no selection is a no-op', () => {
    const start = initialSession()
    const after = checkpointSessionReducer(start, { type: 'submit', score: wrong })
    expect(after).toBe(start)
  })

  it('ignores selection changes once locked', () => {
    const locked = submit(initialSession(), 'halyard', right)
    const after = checkpointSessionReducer(locked, { type: 'select', id: 'sheet' })
    expect(after).toBe(locked)
  })

  it('never mutates its input state', () => {
    const start = Object.freeze(initialSession())
    expect(() => checkpointSessionReducer(start, { type: 'select', id: 'sheet' })).not.toThrow()
    const selected = Object.freeze(checkpointSessionReducer(start, { type: 'select', id: 'sheet' }))
    expect(() => checkpointSessionReducer(selected, { type: 'submit', score: wrong })).not.toThrow()
    expect(start.selected).toBeNull()
  })
})
