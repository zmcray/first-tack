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
