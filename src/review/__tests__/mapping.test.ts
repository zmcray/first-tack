import { describe, expect, it } from 'vitest'
import type { DrillResult } from '../../drills/schema'
import { candidateFromCheckpointMiss, candidateFromDrillResult } from '../mapping'

const drillResult = (over: Partial<DrillResult> = {}): DrillResult => ({
  drillId: 'd-hold-close-haul',
  subSkill: 'hold-close-hauled',
  passed: false,
  simElapsedS: 30,
  gap: 'drifted-to-no-go',
  criteriaVersion: 1,
  attemptId: 'a-42',
  at: 5000,
  ...over,
})

describe('candidateFromCheckpointMiss', () => {
  it('keys by checkpoint and carries the matched misconception + option', () => {
    const input = candidateFromCheckpointMiss({
      lessonId: 'l-02',
      checkpointId: 'cp-wind',
      optionId: 'opt-b',
      misconceptionId: 'm-true-vs-apparent',
      at: 1234,
    })
    expect(input.cardKey).toBe('checkpoint:l-02:cp-wind')
    expect(input.misconceptionId).toBe('m-true-vs-apparent')
    expect(input.source).toMatchObject({ kind: 'checkpoint', optionId: 'opt-b', misconceptionId: 'm-true-vs-apparent' })
    expect(input.incident).toEqual({ id: 'cp-wind:1234', at: 1234 })
  })

  it('produces a candidate even when no misconception matched', () => {
    const input = candidateFromCheckpointMiss({ lessonId: 'l-01', checkpointId: 'cp-x', at: 7 })
    expect(input.cardKey).toBe('checkpoint:l-01:cp-x')
    expect(input.misconceptionId).toBeUndefined()
  })
})

describe('candidateFromDrillResult', () => {
  it('maps a failed drill with a gap to a sub-skill-keyed input (incident id = attemptId)', () => {
    const input = candidateFromDrillResult(drillResult())
    expect(input).not.toBeNull()
    expect(input!.cardKey).toBe('drill:hold-close-hauled')
    expect(input!.subSkill).toBe('hold-close-hauled')
    expect(input!.source).toMatchObject({ kind: 'drill', gap: 'drifted-to-no-go' })
    expect(input!.incident).toEqual({ id: 'a-42', at: 5000 })
  })

  it('returns null for a passed drill', () => {
    expect(candidateFromDrillResult(drillResult({ passed: true, gap: undefined }))).toBeNull()
  })

  it('returns null for a fail with no gap code', () => {
    expect(candidateFromDrillResult(drillResult({ passed: false, gap: undefined }))).toBeNull()
  })
})
