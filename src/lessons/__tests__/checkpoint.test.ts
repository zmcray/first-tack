import { describe, expect, it } from 'vitest'
import { NO_GO_HALF_ANGLE_RAD, pointOfSail, toRad } from '../../sim'
import { scoreCheckpoint } from '../checkpoint'
import type { CheckpointQuestion } from '../schema'

describe('scoreCheckpoint — point-of-sail (derived from the sim)', () => {
  it('scores the derived band correct and any other band incorrect', () => {
    const question: CheckpointQuestion = { kind: 'point-of-sail', windRad: toRad(90) }

    const right = scoreCheckpoint(question, { band: 'beam-reach' })
    expect(right.correct).toBe(true)

    const wrong = scoreCheckpoint(question, { band: 'close-hauled' })
    expect(wrong.correct).toBe(false)
  })

  it('derives correctAnswer from pointOfSail(windRad), not a duplicated literal', () => {
    const question: CheckpointQuestion = { kind: 'point-of-sail', windRad: toRad(90) }
    const { correctAnswer } = scoreCheckpoint(question, { band: 'beam-reach' })
    expect(correctAnswer).toBe(pointOfSail(toRad(90)))
  })

  it('correctAnswer equals pointOfSail(windRad) across several angles (derivation, not a table)', () => {
    const angles = [
      toRad(0),
      NO_GO_HALF_ANGLE_RAD * 0.5,
      toRad(50),
      toRad(70),
      toRad(90),
      toRad(130),
      toRad(170),
    ]
    for (const windRad of angles) {
      const question: CheckpointQuestion = { kind: 'point-of-sail', windRad }
      const { correctAnswer } = scoreCheckpoint(question, { band: 'anything' })
      expect(correctAnswer).toBe(pointOfSail(windRad))
    }
  })
})

describe('scoreCheckpoint — no-go boundary (pins the `<` classifier)', () => {
  it('classifies exactly NO_GO_HALF_ANGLE_RAD as close-hauled, NOT no-go', () => {
    // Guards the sim contract that U3 depends on: strict `<`, so the boundary
    // itself is close-hauled. If this flips, content authors could place a
    // no-go question at the boundary and it would silently mis-grade.
    expect(pointOfSail(NO_GO_HALF_ANGLE_RAD)).toBe('close-hauled')
  })

  it('an angle strictly inside the wedge scores a no-go answer correct', () => {
    const question: CheckpointQuestion = {
      kind: 'point-of-sail',
      windRad: NO_GO_HALF_ANGLE_RAD * 0.5,
    }
    const result = scoreCheckpoint(question, { band: 'no-go' })
    expect(result.correct).toBe(true)
    expect(result.correctAnswer).toBe('no-go')
  })

  it('a no-go answer at EXACTLY the boundary is incorrect (boundary is close-hauled)', () => {
    const question: CheckpointQuestion = {
      kind: 'point-of-sail',
      windRad: NO_GO_HALF_ANGLE_RAD,
    }
    const result = scoreCheckpoint(question, { band: 'no-go' })
    expect(result.correct).toBe(false)
    expect(result.correctAnswer).toBe('close-hauled')
  })
})

describe('scoreCheckpoint — multiple-choice / identify (stable option ids)', () => {
  const mc: CheckpointQuestion = {
    kind: 'multiple-choice',
    options: [
      { id: 'port', label: 'Port' },
      { id: 'starboard', label: 'Starboard' },
    ],
    answerId: 'starboard',
  }

  const identify: CheckpointQuestion = {
    kind: 'identify',
    options: [
      { id: 'windward', label: 'Windward' },
      { id: 'leeward', label: 'Leeward' },
    ],
    answerId: 'leeward',
  }

  it('multiple-choice: correct when optionId matches answerId', () => {
    expect(scoreCheckpoint(mc, { optionId: 'starboard' })).toEqual({
      correct: true,
      correctAnswer: 'starboard',
    })
  })

  it('multiple-choice: incorrect when optionId does not match', () => {
    const result = scoreCheckpoint(mc, { optionId: 'port' })
    expect(result.correct).toBe(false)
    expect(result.correctAnswer).toBe('starboard')
  })

  it('identify: correct when optionId matches answerId', () => {
    expect(scoreCheckpoint(identify, { optionId: 'leeward' })).toEqual({
      correct: true,
      correctAnswer: 'leeward',
    })
  })

  it('identify: incorrect when optionId does not match', () => {
    const result = scoreCheckpoint(identify, { optionId: 'windward' })
    expect(result.correct).toBe(false)
    expect(result.correctAnswer).toBe('leeward')
  })

  it('an absent / undefined optionId is incorrect', () => {
    expect(scoreCheckpoint(mc, {}).correct).toBe(false)
  })
})

describe('scoreCheckpoint — stable-id guard (order independence)', () => {
  it('reversing the options array does not change scoring for the same optionId', () => {
    const original: CheckpointQuestion = {
      kind: 'multiple-choice',
      options: [
        { id: 'a', label: 'A' },
        { id: 'b', label: 'B' },
        { id: 'c', label: 'C' },
      ],
      answerId: 'b',
    }
    const reversed: CheckpointQuestion = {
      kind: 'multiple-choice',
      options: [...original.options].reverse(),
      answerId: 'b',
    }

    expect(scoreCheckpoint(original, { optionId: 'b' })).toEqual(
      scoreCheckpoint(reversed, { optionId: 'b' }),
    )
    expect(scoreCheckpoint(original, { optionId: 'a' })).toEqual(
      scoreCheckpoint(reversed, { optionId: 'a' }),
    )
  })
})
