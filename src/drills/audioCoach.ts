import type { DrillEvalState } from './evaluator'
import type { DrillCriteria } from './schema'

export interface SpeechUtteranceLike {
  text: string
  rate: number
  pitch: number
  volume: number
}

export interface SpeechSynthLike {
  speak(utterance: SpeechUtteranceLike): void
  cancel(): void
}

export interface AudioCoach {
  speak(text: string, options?: { force?: boolean }): boolean
  stop(): void
}

export interface AudioCoachOptions {
  readonly synth: SpeechSynthLike
  readonly createUtterance: (text: string) => SpeechUtteranceLike
  readonly nowMs?: () => number
  readonly duplicateWindowMs?: number
}

/** The minimal drill shape cue production needs (a `Drill` satisfies it structurally). */
export interface CueSpec {
  readonly criteria: DrillCriteria
}

/**
 * The spoken cue for the current grading phase — a COARSE, stable string (never the
 * ticking HUD counter), so the coach's duplicate window suppresses repeats and the
 * speech queue stays bounded while the phase holds (MCR-462).
 */
export function cueForEval(drill: CueSpec, evalState: DrillEvalState): string {
  if (drill.criteria.kind === 'hold-band') {
    return evalState.holdS > 0
      ? `Holding ${drill.criteria.band}. Keep it steady.`
      : `Find ${drill.criteria.band} and hold it.`
  }
  return evalState.maneuverArmed
    ? 'Maneuver done. Now sail through the gate.'
    : `${drill.criteria.afterManeuver === 'tack' ? 'Tack' : 'Jibe'}, then cross the gate.`
}

const normalizeCue = (text: string): string => text.replace(/\s+/g, ' ').trim()

export const createAudioCoach = ({
  synth,
  createUtterance,
  nowMs = () => performance.now(),
  duplicateWindowMs = 4500,
}: AudioCoachOptions): AudioCoach => {
  let lastCue = ''
  let lastAt = -Infinity

  return {
    speak(text, options = {}) {
      const cue = normalizeCue(text)
      if (!cue) return false

      const now = nowMs()
      if (!options.force && cue === lastCue && now - lastAt < duplicateWindowMs) return false

      const utterance = createUtterance(cue)
      utterance.rate = 0.95
      utterance.pitch = 1
      utterance.volume = 0.9
      synth.speak(utterance)
      lastCue = cue
      lastAt = now
      return true
    },
    stop() {
      synth.cancel()
    },
  }
}

interface BrowserSpeechScope {
  readonly speechSynthesis?: SpeechSynthLike
  readonly SpeechSynthesisUtterance?: new (text: string) => SpeechUtteranceLike
}

export const createBrowserAudioCoach = (
  scope: BrowserSpeechScope = globalThis as unknown as BrowserSpeechScope,
): AudioCoach | null => {
  const Utterance = scope.SpeechSynthesisUtterance
  if (!scope.speechSynthesis || !Utterance) return null
  return createAudioCoach({
    synth: scope.speechSynthesis,
    createUtterance: (text) => new Utterance(text),
  })
}
