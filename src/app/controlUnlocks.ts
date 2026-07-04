import type { ControlAction } from '../render/controls'
import type { LessonId, Progress } from '../lessons/schema'
import { isLessonComplete } from '../lessons/unlocks'

export type ControlUnlockId = 'tiller' | 'main-sheet' | 'jib-sheet'

export interface ControlUnlockStep {
  readonly id: ControlUnlockId
  readonly label: string
  readonly actions: readonly ControlAction[]
  readonly requiredLessonId: LessonId
  readonly requiredLessonTitle: string
}

export interface ControlUnlock extends ControlUnlockStep {
  readonly unlocked: boolean
}

export const CONTROL_UNLOCK_STEPS: readonly ControlUnlockStep[] = [
  {
    id: 'tiller',
    label: 'Tiller',
    actions: ['rudder-port', 'rudder-starboard'],
    requiredLessonId: 'l1-boat-and-language',
    requiredLessonTitle: 'Boat and Language',
  },
  {
    id: 'main-sheet',
    label: 'Main sheet',
    actions: ['main-in', 'main-ease'],
    requiredLessonId: 'l2-where-is-the-wind',
    requiredLessonTitle: 'Where Is the Wind?',
  },
  {
    id: 'jib-sheet',
    label: 'Jib sheet',
    actions: ['jib-in', 'jib-ease'],
    requiredLessonId: 'l3-points-of-sail',
    requiredLessonTitle: 'Points of Sail',
  },
]

export function deriveControlUnlocks(progress: Progress): readonly ControlUnlock[] {
  return CONTROL_UNLOCK_STEPS.map((step) => ({
    ...step,
    unlocked: isLessonComplete(progress, step.requiredLessonId),
  }))
}

export function isControlActionUnlocked(
  action: ControlAction,
  unlocks: readonly ControlUnlock[],
): boolean {
  return unlocks.find((unlock) => unlock.actions.includes(action))?.unlocked ?? true
}
