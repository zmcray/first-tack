import type { DrillResults } from '../drills/results'
import type { Progress, SubSkillId, TutorRung } from '../lessons/schema'
import type { ReviewCards } from '../review/store'

export const SUB_SKILLS: readonly SubSkillId[] = [
  'boat-tour',
  'find-the-wind',
  'hold-close-hauled',
  'points-of-sail-ladder',
  'escape-irons',
  'tack-through-gate',
  'jibe-through-gate',
]

export type MasteryLevel = 'unobserved' | 'needs-work' | 'building' | 'mastered'
export type MasteryNextAction = 'introduce' | 'review' | 'practice' | 'maintain'
export type MasteryStage = 'unseen' | 'apprentice' | 'guru' | 'master'

export interface MasteryEvidence {
  readonly checkpoint: {
    readonly correct: number
    readonly helpedCorrect: number
    readonly incorrect: number
  }
  readonly drill: {
    readonly passed: number
    readonly failed: number
  }
  readonly review: {
    readonly cards: number
    readonly occurrences: number
  }
}

export interface SkillMastery {
  readonly subSkill: SubSkillId
  /** 0..1 derived strength. Unobserved skills return 0. */
  readonly score: number
  /** 0..1 evidence density; useful for UI confidence copy later. */
  readonly confidence: number
  readonly level: MasteryLevel
  readonly stage: MasteryStage
  readonly nextAction: MasteryNextAction
  readonly evidence: MasteryEvidence
}

export interface MasteryInput {
  readonly progress: Progress
  readonly drillResults: DrillResults
  readonly reviewCards: ReviewCards
  /** Explicit checkpoint→skill map. Unmapped checkpoint evidence is ignored and reported. */
  readonly checkpointSkills?: Readonly<Record<string, SubSkillId>>
  /** Misconception tags can recover a skill when a review card source has no `subSkill`. */
  readonly misconceptionSkills?: Readonly<Record<string, SubSkillId>>
  /** Optional narrowed list for lesson/unit summaries. Defaults to every shipped sub-skill. */
  readonly subSkills?: readonly SubSkillId[]
}

export interface MasterySummary {
  readonly skills: readonly SkillMastery[]
  readonly bySkill: Readonly<Partial<Record<SubSkillId, SkillMastery>>>
  readonly unmapped: {
    readonly checkpoints: readonly string[]
    readonly reviewCards: readonly string[]
  }
}

interface MutableEvidence {
  positive: number
  negative: number
  checkpointCorrect: number
  checkpointHelpedCorrect: number
  checkpointIncorrect: number
  drillPassed: number
  drillFailed: number
  reviewCards: number
  reviewOccurrences: number
}

const emptyEvidence = (): MutableEvidence => ({
  positive: 0,
  negative: 0,
  checkpointCorrect: 0,
  checkpointHelpedCorrect: 0,
  checkpointIncorrect: 0,
  drillPassed: 0,
  drillFailed: 0,
  reviewCards: 0,
  reviewOccurrences: 0,
})

const clamp01 = (n: number): number => Math.max(0, Math.min(1, n))

const unique = <T>(items: readonly T[]): readonly T[] => [...new Set(items)]

const checkpointCorrectWeight = (rung: TutorRung | undefined): number => {
  switch (rung) {
    case undefined:
      return 1
    case 'pump':
      return 0.75
    case 'hint':
      return 0.55
    case 'prompt':
      return 0.4
    case 'tell':
      return 0.35
  }
}

const levelFor = (score: number, observed: boolean): MasteryLevel => {
  if (!observed) return 'unobserved'
  if (score >= 0.8) return 'mastered'
  if (score >= 0.55) return 'building'
  return 'needs-work'
}

const nextActionFor = (level: MasteryLevel, reviewOccurrences: number): MasteryNextAction => {
  switch (level) {
    case 'unobserved':
      return 'introduce'
    case 'needs-work':
      return reviewOccurrences > 0 ? 'review' : 'practice'
    case 'building':
      return 'practice'
    case 'mastered':
      return 'maintain'
  }
}

const stageFor = (level: MasteryLevel): MasteryStage => {
  switch (level) {
    case 'unobserved':
      return 'unseen'
    case 'needs-work':
      return 'apprentice'
    case 'building':
      return 'guru'
    case 'mastered':
      return 'master'
  }
}

const toSkillMastery = (subSkill: SubSkillId, e: MutableEvidence): SkillMastery => {
  const totalWeight = e.positive + e.negative
  const observed = totalWeight > 0
  const score = observed ? clamp01(0.5 + (e.positive - e.negative) / (2 * Math.max(1, totalWeight))) : 0
  const confidence = clamp01(totalWeight)
  const level = levelFor(score, observed)

  return {
    subSkill,
    score,
    confidence,
    level,
    stage: stageFor(level),
    nextAction: nextActionFor(level, e.reviewOccurrences),
    evidence: {
      checkpoint: {
        correct: e.checkpointCorrect,
        helpedCorrect: e.checkpointHelpedCorrect,
        incorrect: e.checkpointIncorrect,
      },
      drill: {
        passed: e.drillPassed,
        failed: e.drillFailed,
      },
      review: {
        cards: e.reviewCards,
        occurrences: e.reviewOccurrences,
      },
    },
  }
}

export function deriveMastery(input: MasteryInput): MasterySummary {
  const subSkills = unique(input.subSkills ?? SUB_SKILLS)
  const buckets = new Map<SubSkillId, MutableEvidence>()
  for (const subSkill of subSkills) buckets.set(subSkill, emptyEvidence())

  const mappedCheckpoints = new Set<string>()
  const unmappedCheckpoints: string[] = []
  const unmappedReviewCards: string[] = []

  for (const lesson of Object.values(input.progress.lessons)) {
    for (const [checkpointId, checkpoint] of Object.entries(lesson.checkpoints)) {
      const subSkill = input.checkpointSkills?.[checkpointId]
      const bucket = subSkill ? buckets.get(subSkill) : undefined
      if (!bucket) {
        if (!mappedCheckpoints.has(checkpointId)) unmappedCheckpoints.push(checkpointId)
        mappedCheckpoints.add(checkpointId)
        continue
      }
      mappedCheckpoints.add(checkpointId)

      for (const attempt of checkpoint.attempts) {
        if (attempt.correct) {
          const weight = checkpointCorrectWeight(attempt.tutorRung)
          bucket.positive += weight
          if (attempt.tutorRung === undefined) bucket.checkpointCorrect += 1
          else bucket.checkpointHelpedCorrect += 1
        } else {
          bucket.negative += 0.7
          bucket.checkpointIncorrect += 1
        }
      }
    }
  }

  for (const results of Object.values(input.drillResults.drills)) {
    for (const result of results) {
      const bucket = buckets.get(result.subSkill)
      if (!bucket) continue
      if (result.passed) {
        bucket.positive += 1.2
        bucket.drillPassed += 1
      } else {
        bucket.negative += 0.9
        bucket.drillFailed += 1
      }
    }
  }

  for (const card of Object.values(input.reviewCards.cards)) {
    const subSkill = card.subSkill ?? (card.misconceptionId ? input.misconceptionSkills?.[card.misconceptionId] : undefined)
    const bucket = subSkill ? buckets.get(subSkill) : undefined
    if (!bucket) {
      unmappedReviewCards.push(card.cardKey)
      continue
    }
    bucket.reviewCards += 1
    bucket.reviewOccurrences += card.occurrences
    bucket.negative += Math.min(1, 0.25 * card.occurrences)
  }

  const skills = subSkills.map((subSkill) => toSkillMastery(subSkill, buckets.get(subSkill) ?? emptyEvidence()))
  const bySkill = Object.fromEntries(skills.map((s) => [s.subSkill, s])) as Partial<Record<SubSkillId, SkillMastery>>

  return {
    skills,
    bySkill,
    unmapped: {
      checkpoints: unique(unmappedCheckpoints),
      reviewCards: unique(unmappedReviewCards),
    },
  }
}
