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

/** Drive: select an option then submit a score. */
const submit = (state: CheckpointSessionState, id: string, score: CheckpointScore) =>
  checkpointSessionReducer(checkpointSessionReducer(state, { type: 'select', id }), { type: 'submit', score })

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

  it('re-submitting the identical wrong selection does NOT advance the rung (anti-bottom-out)', () => {
    const t1 = submit(initialSession(), 'sheet', wrong)
    // same selection 'sheet' is still set; submit again without changing it
    const t1again = checkpointSessionReducer(t1, { type: 'submit', score: wrong })
    expect(t1again.turn).toBe(1)
  })

  it('a CHANGED wrong selection advances the rung', () => {
    const t1 = submit(initialSession(), 'sheet', wrong)
    const t2 = submit(t1, 'shroud', wrong)
    expect(t2.turn).toBe(2)
    expect(t2.pendingAttempt).toMatchObject({ tutorRung: 'hint' })
  })

  it('climbs to turn 4 (tell) over changed wrong picks and never exceeds 4', () => {
    let s = submit(initialSession(), 'a', wrong) // turn 1
    s = submit(s, 'b', wrong) // turn 2
    s = submit(s, 'c', wrong) // turn 3
    s = submit(s, 'd', wrong) // turn 4
    expect(s.turn).toBe(4)
    expect(s.pendingAttempt).toMatchObject({ tutorRung: 'tell' })
    s = submit(s, 'e', wrong) // still 4
    expect(s.turn).toBe(4)
  })

  it('a correct answer after reaching the prompt rung records tutorRung "prompt"', () => {
    let s = submit(initialSession(), 'a', wrong) // turn 1 (pump)
    s = submit(s, 'b', wrong) // turn 2 (hint)
    s = submit(s, 'c', wrong) // turn 3 (prompt)
    s = checkpointSessionReducer(s, { type: 'tutorMoveResolved', move: move({ rung: 'prompt' }) })
    const locked = submit(s, 'halyard', right)
    expect(locked.status).toBe('locked')
    expect(locked.pendingAttempt).toMatchObject({ correct: true, tutorRung: 'prompt' })
  })

  it('tutorMoveFailed surfaces a fallback move so the panel never hangs', () => {
    const awaiting = submit(initialSession(), 'sheet', wrong)
    const failed = checkpointSessionReducer(awaiting, { type: 'tutorMoveFailed', text: 'Let us look again.' })
    expect(failed.status).toBe('showingMove')
    expect(failed.move?.text).toBe('Let us look again.')
  })

  it('attemptRecorded clears the pending attempt (so the effect fires once)', () => {
    const s = submit(initialSession(), 'sheet', wrong)
    expect(s.pendingAttempt).not.toBeNull()
    const cleared = checkpointSessionReducer(s, { type: 'attemptRecorded' })
    expect(cleared.pendingAttempt).toBeNull()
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
