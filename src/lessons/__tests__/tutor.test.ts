import { describe, expect, it } from 'vitest'
import { createElement } from 'react'
import type { CheckpointAnswer } from '../checkpoint'
import {
  createTutorContext,
  DEFAULT_PUMP,
  requestTutorMove,
  scriptedTutor,
  serializeTutorCheckpoint,
  type TutorMove,
  type TutorStrategy,
} from '../tutor'
import type { Checkpoint } from '../schema'

/** A choice checkpoint with a full ladder + one option-keyed misconception. */
const choiceCheckpoint = (over: Partial<Checkpoint> = {}): Checkpoint => ({
  id: 'cp',
  prompt: 'q',
  question: {
    kind: 'multiple-choice',
    options: [
      { id: 'halyard', label: 'A halyard' },
      { id: 'sheet', label: 'A sheet' },
      { id: 'shroud', label: 'A shroud' },
    ],
    answerId: 'halyard',
  },
  misconceptions: [
    {
      id: 'm-standing',
      text: 'standing vs running rigging',
      triggers: { optionIds: ['shroud'] },
      remediation: 'A shroud is standing rigging — it holds the mast, it never raises a sail.',
    },
  ],
  tutor: {
    hint: 'HINT toward halyard',
    prompt: 'PROMPT toward halyard',
    tell: 'TELL: a halyard raises the sail',
  },
  ...over,
})

const ans = (optionId: string): CheckpointAnswer => ({ optionId })

const ask = (cp: Checkpoint, answer: CheckpointAnswer, turn: number): Promise<TutorMove> =>
  scriptedTutor.next(createTutorContext({ checkpoint: cp, answer, score: { correct: false, correctAnswer: 'halyard' }, turn }))

describe('tutor context serialization', () => {
  it('turns checkpoint prompt and option labels into plain JSON-safe text', () => {
    const checkpoint = choiceCheckpoint({
      prompt: createElement('p', null, 'Which ', createElement('strong', null, 'line'), ' raises the sail?'),
      question: {
        kind: 'multiple-choice',
        options: [
          { id: 'halyard', label: createElement('span', null, 'A halyard') },
          { id: 'sheet', label: 'A sheet' },
        ],
        answerId: 'halyard',
      },
    })

    const serial = serializeTutorCheckpoint(checkpoint)
    expect(serial.promptText).toBe('Which line raises the sail?')
    expect(serial.question).toMatchObject({
      kind: 'multiple-choice',
      options: [
        { id: 'halyard', label: 'A halyard' },
        { id: 'sheet', label: 'A sheet' },
      ],
      answerId: 'halyard',
    })
    expect(JSON.parse(JSON.stringify(serial))).toEqual(serial)
  })
})

describe('scriptedTutor — rung sequencing', () => {
  it('serves pump → hint → prompt → tell at turns 1 → 2 → 3 → 4', async () => {
    const cp = choiceCheckpoint()
    expect((await ask(cp, ans('sheet'), 1)).rung).toBe('pump')
    expect((await ask(cp, ans('sheet'), 2)).rung).toBe('hint')
    expect((await ask(cp, ans('sheet'), 3)).rung).toBe('prompt')
    expect((await ask(cp, ans('sheet'), 4)).rung).toBe('tell')
  })

  it('tell is the floor: turns 5+ stay on tell with isFloor true; earlier rungs are not floor', async () => {
    const cp = choiceCheckpoint()
    const tell = await ask(cp, ans('sheet'), 5)
    expect(tell.rung).toBe('tell')
    expect(tell.isFloor).toBe(true)
    expect((await ask(cp, ans('sheet'), 99)).rung).toBe('tell')
    expect((await ask(cp, ans('sheet'), 1)).isFloor).toBe(false)
    expect((await ask(cp, ans('sheet'), 3)).isFloor).toBe(false)
  })

  it('clamps a 0/negative turn up to the pump rung', async () => {
    const cp = choiceCheckpoint()
    expect((await ask(cp, ans('sheet'), 0)).rung).toBe('pump')
  })
})

describe('scriptedTutor — pump text', () => {
  it('uses the default pump when none is authored', async () => {
    const cp = choiceCheckpoint({ tutor: { hint: 'h', prompt: 'p', tell: 't' } })
    expect((await ask(cp, ans('sheet'), 1)).text).toBe(DEFAULT_PUMP)
  })

  it('uses the authored pump when present', async () => {
    const cp = choiceCheckpoint({ tutor: { pump: 'AUTHORED PUMP', hint: 'h', prompt: 'p', tell: 't' } })
    expect((await ask(cp, ans('sheet'), 1)).text).toBe('AUTHORED PUMP')
  })
})

describe('scriptedTutor — misconception matching (hint/prompt only)', () => {
  it('a wrong optionId in triggers yields the remediation + matchedMisconceptionId at the hint rung', async () => {
    const cp = choiceCheckpoint()
    const move = await ask(cp, ans('shroud'), 2)
    expect(move.rung).toBe('hint')
    expect(move.matchedMisconceptionId).toBe('m-standing')
    expect(move.text).toContain('standing rigging')
  })

  it('a wrong band in triggers matches for a point-of-sail question', async () => {
    const cp: Checkpoint = {
      id: 'cp-pos',
      prompt: 'q',
      question: { kind: 'point-of-sail', windRad: 1.5 },
      misconceptions: [
        { id: 'm-run', text: 'downwind is calm', triggers: { bands: ['run'] }, remediation: 'REMEDIATION run' },
      ],
      tutor: { hint: 'h', prompt: 'p', tell: 't' },
    }
    const move = await scriptedTutor.next({
      checkpoint: serializeTutorCheckpoint(cp),
      answer: { band: 'run' },
      score: { correct: false, correctAnswer: 'beam-reach' },
      turn: 3,
    })
    expect(move.rung).toBe('prompt')
    expect(move.matchedMisconceptionId).toBe('m-run')
    expect(move.text).toBe('REMEDIATION run')
  })

  it('a wrong answer matching no misconception returns the generic rung, no matchedMisconceptionId', async () => {
    const cp = choiceCheckpoint()
    const move = await ask(cp, ans('sheet'), 2)
    expect(move.text).toBe('HINT toward halyard')
    expect(move.matchedMisconceptionId).toBeUndefined()
  })

  it('a matched misconception with no remediation still records the match but falls back to the generic rung', async () => {
    const cp = choiceCheckpoint({
      misconceptions: [{ id: 'm-bare', text: 'bare', triggers: { optionIds: ['shroud'] } }],
    })
    const move = await ask(cp, ans('shroud'), 3)
    expect(move.matchedMisconceptionId).toBe('m-bare')
    expect(move.text).toBe('PROMPT toward halyard')
  })

  it('when two misconceptions match the same wrong answer, first-in-array wins (deterministic precedence)', async () => {
    const cp = choiceCheckpoint({
      misconceptions: [
        { id: 'm-first', text: 'first', triggers: { optionIds: ['shroud'] }, remediation: 'FIRST remediation' },
        { id: 'm-second', text: 'second', triggers: { optionIds: ['shroud'] }, remediation: 'SECOND remediation' },
      ],
    })
    const move = await ask(cp, ans('shroud'), 2)
    expect(move.matchedMisconceptionId).toBe('m-first')
    expect(move.text).toBe('FIRST remediation')
  })

  it('does not tailor the pump or the tell to a misconception (reveal stays the answer)', async () => {
    const cp = choiceCheckpoint()
    expect((await ask(cp, ans('shroud'), 1)).matchedMisconceptionId).toBeUndefined()
    const tell = await ask(cp, ans('shroud'), 4)
    expect(tell.matchedMisconceptionId).toBeUndefined()
    expect(tell.text).toBe('TELL: a halyard raises the sail')
  })
})

describe('scriptedTutor — robustness', () => {
  it('does not crash if called with a correct score (documents the violated precondition)', async () => {
    const cp = choiceCheckpoint()
    const move = await scriptedTutor.next({
      checkpoint: serializeTutorCheckpoint(cp),
      answer: ans('halyard'),
      score: { correct: true, correctAnswer: 'halyard' },
      turn: 1,
    })
    expect(move.rung).toBeDefined()
  })
})

describe('scriptedTutor — pluggability', () => {
  it('a hand-written async strategy satisfies the same TutorStrategy contract', async () => {
    const fake: TutorStrategy = {
      next: async () => ({ rung: 'hint', text: 'from an LLM', isFloor: false }),
    }
    const move = await fake.next(createTutorContext({
      checkpoint: choiceCheckpoint(),
      answer: ans('sheet'),
      score: { correct: false, correctAnswer: 'halyard' },
      turn: 2,
    }))
    expect(move.text).toBe('from an LLM')
  })

  it('passes AbortSignal and timeout metadata to a strategy', async () => {
    const controller = new AbortController()
    let seenSignal: AbortSignal | undefined
    let seenTimeout: number | undefined
    const fake: TutorStrategy = {
      next: async (_ctx, options) => {
        seenSignal = options?.signal
        seenTimeout = options?.timeoutMs
        return { rung: 'hint', text: 'ok', isFloor: false }
      },
    }

    await requestTutorMove(
      fake,
      createTutorContext({
        checkpoint: choiceCheckpoint(),
        answer: ans('sheet'),
        score: { correct: false, correctAnswer: 'halyard' },
        turn: 2,
      }),
      { signal: controller.signal, timeoutMs: 123 },
    )

    expect(seenSignal).toBe(controller.signal)
    expect(seenTimeout).toBe(123)
  })

  it('rejects a hanging strategy on timeout', async () => {
    const hanging: TutorStrategy = {
      next: () => new Promise<TutorMove>(() => {}),
    }

    await expect(
      requestTutorMove(
        hanging,
        createTutorContext({
          checkpoint: choiceCheckpoint(),
          answer: ans('sheet'),
          score: { correct: false, correctAnswer: 'halyard' },
          turn: 2,
        }),
        { timeoutMs: 1 },
      ),
    ).rejects.toThrow('Tutor request timed out')
  })

  it('rejects immediately when the request signal aborts', async () => {
    const controller = new AbortController()
    const hanging: TutorStrategy = {
      next: () => new Promise<TutorMove>(() => {}),
    }

    const promise = requestTutorMove(
      hanging,
      createTutorContext({
        checkpoint: choiceCheckpoint(),
        answer: ans('sheet'),
        score: { correct: false, correctAnswer: 'halyard' },
        turn: 2,
      }),
      { signal: controller.signal },
    )
    controller.abort()

    await expect(promise).rejects.toThrow('Tutor request aborted')
  })
})
