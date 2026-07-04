import { describe, expect, it } from 'vitest'
import { emptyDrillResults } from '../../drills/results'
import type { DrillResult } from '../../drills/schema'
import { emptyProgress } from '../../lessons/progress'
import type { CheckpointAttempt, Progress, SubSkillId } from '../../lessons/schema'
import { emptyReviewCards } from '../../review/store'
import type { ReviewCardCandidate } from '../../review/schema'
import { deriveMastery, SUB_SKILLS, type MasteryInput } from '../model'

const COURSE = 'course'
const VERSION = 1

const attempt = (over: Partial<CheckpointAttempt> = {}): CheckpointAttempt => ({
  selectedId: 'answer',
  correctAtTime: 'answer',
  correct: true,
  at: 1,
  ...over,
})

const progressWithAttempts = (
  checkpointId: string,
  attempts: readonly CheckpointAttempt[],
  lessonId = 'lesson-1',
): Progress => ({
  ...emptyProgress(COURSE, VERSION),
  lessons: {
    [lessonId]: {
      status: 'in-progress',
      lastVisitedAt: 1,
      checkpoints: {
        [checkpointId]: { attempts },
      },
    },
  },
})

const drillResult = (over: Partial<DrillResult> = {}): DrillResult => ({
  drillId: 'drill',
  subSkill: 'tack-through-gate',
  passed: true,
  simElapsedS: 12,
  criteriaVersion: 1,
  attemptId: 'attempt-1',
  at: 1,
  ...over,
})

const reviewCard = (over: Partial<ReviewCardCandidate> = {}): ReviewCardCandidate => ({
  cardKey: 'card',
  source: { kind: 'sim', mistakeKind: 'pinching', subSkill: 'hold-close-hauled' },
  subSkill: 'hold-close-hauled',
  occurrences: 1,
  firstAt: 1,
  lastAt: 1,
  incidents: [{ id: 'incident-1', at: 1 }],
  ...over,
})

const input = (over: Partial<MasteryInput> = {}): MasteryInput => ({
  progress: emptyProgress(COURSE, VERSION),
  drillResults: emptyDrillResults(COURSE),
  reviewCards: emptyReviewCards(COURSE),
  checkpointSkills: {},
  ...over,
})

const skill = (mastery: ReturnType<typeof deriveMastery>, subSkill: SubSkillId) => {
  const found = mastery.bySkill[subSkill]
  expect(found).toBeDefined()
  return found!
}

describe('deriveMastery', () => {
  it('returns every shipped sub-skill as unobserved for empty inputs', () => {
    const mastery = deriveMastery(input())
    expect(mastery.skills.map((s) => s.subSkill)).toEqual(SUB_SKILLS)
    expect(mastery.skills.every((s) => s.level === 'unobserved')).toBe(true)
    expect(mastery.skills.every((s) => s.nextAction === 'introduce')).toBe(true)
  })

  it('treats a first-try correct checkpoint as strong mastery evidence', () => {
    const mastery = deriveMastery(
      input({
        progress: progressWithAttempts('cp-wind', [attempt()]),
        checkpointSkills: { 'cp-wind': 'find-the-wind' },
      }),
    )
    const found = skill(mastery, 'find-the-wind')
    expect(found.level).toBe('mastered')
    expect(found.stage).toBe('master')
    expect(found.nextAction).toBe('maintain')
    expect(found.evidence.checkpoint.correct).toBe(1)
    expect(found.score).toBeGreaterThanOrEqual(0.8)
  })

  it('weights a correct answer after tell as weak evidence, not mastery', () => {
    const mastery = deriveMastery(
      input({
        progress: progressWithAttempts('cp-wind', [attempt({ correct: true, tutorRung: 'tell' })]),
        checkpointSkills: { 'cp-wind': 'find-the-wind' },
      }),
    )
    const found = skill(mastery, 'find-the-wind')
    expect(found.level).toBe('building')
    expect(found.stage).toBe('guru')
    expect(found.evidence.checkpoint.helpedCorrect).toBe(1)
    expect(found.score).toBeLessThan(0.8)
  })

  it('combines failed drill attempts and review-card occurrences into needs-work', () => {
    const mastery = deriveMastery(
      input({
        drillResults: {
          ...emptyDrillResults(COURSE),
          drills: {
            tack: [
              drillResult({
                drillId: 'tack',
                subSkill: 'tack-through-gate',
                passed: false,
                gap: 'stalled-in-the-turn',
              }),
            ],
          },
        },
        reviewCards: {
          ...emptyReviewCards(COURSE),
          cards: {
            'drill:tack-through-gate': reviewCard({
              cardKey: 'drill:tack-through-gate',
              source: {
                kind: 'drill',
                drillId: 'tack',
                subSkill: 'tack-through-gate',
                gap: 'stalled-in-the-turn',
              },
              subSkill: 'tack-through-gate',
              occurrences: 3,
            }),
          },
        },
      }),
    )
    const found = skill(mastery, 'tack-through-gate')
    expect(found.level).toBe('needs-work')
    expect(found.stage).toBe('apprentice')
    expect(found.nextAction).toBe('review')
    expect(found.evidence.drill.failed).toBe(1)
    expect(found.evidence.review.occurrences).toBe(3)
  })

  it('keeps drill passes as positive evidence when no newer weakness exists', () => {
    const mastery = deriveMastery(
      input({
        drillResults: {
          ...emptyDrillResults(COURSE),
          drills: {
            tack: [drillResult({ subSkill: 'tack-through-gate', passed: true })],
          },
        },
      }),
    )
    const found = skill(mastery, 'tack-through-gate')
    expect(found.level).toBe('mastered')
    expect(found.evidence.drill.passed).toBe(1)
    expect(found.nextAction).toBe('maintain')
  })

  it('maps misconception-tagged review cards when the source lacks a sub-skill', () => {
    const mastery = deriveMastery(
      input({
        misconceptionSkills: { windward: 'find-the-wind' },
        reviewCards: {
          ...emptyReviewCards(COURSE),
          cards: {
            'checkpoint:l1:cp': reviewCard({
              cardKey: 'checkpoint:l1:cp',
              source: { kind: 'checkpoint', lessonId: 'l1', checkpointId: 'cp', misconceptionId: 'windward' },
              subSkill: undefined,
              misconceptionId: 'windward',
              occurrences: 2,
            }),
          },
        },
      }),
    )
    expect(skill(mastery, 'find-the-wind').evidence.review.occurrences).toBe(2)
    expect(mastery.unmapped.reviewCards).toEqual([])
  })

  it('ignores unmapped checkpoint and review evidence without throwing', () => {
    const mastery = deriveMastery(
      input({
        progress: progressWithAttempts('cp-legacy', [attempt({ correct: false })]),
        reviewCards: {
          ...emptyReviewCards(COURSE),
          cards: {
            legacy: reviewCard({
              cardKey: 'legacy',
              source: { kind: 'checkpoint', lessonId: 'l1', checkpointId: 'cp-legacy' },
              subSkill: undefined,
              misconceptionId: undefined,
            }),
          },
        },
      }),
    )
    expect(mastery.unmapped.checkpoints).toEqual(['cp-legacy'])
    expect(mastery.unmapped.reviewCards).toEqual(['legacy'])
  })

  it('accepts a narrowed sub-skill list for lesson-specific summaries', () => {
    const only: readonly SubSkillId[] = ['find-the-wind']
    const mastery = deriveMastery(input({ subSkills: only }))
    expect(mastery.skills.map((s) => s.subSkill)).toEqual(only)
    expect(mastery.bySkill['find-the-wind']).toBeDefined()
  })
})
