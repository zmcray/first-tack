import { isValidElement, type ReactNode } from 'react'
import type { CheckpointAnswer, CheckpointScore } from './checkpoint'
import type { Checkpoint, Misconception, TutorRung } from './schema'

/**
 * The Socratic tutor engine — pure, no DOM. Given a WRONG answer and how many
 * wrong attempts have been made, it returns the next coaching move on a
 * pump → hint → prompt → tell ladder. It sits ON TOP of `scoreCheckpoint`
 * (the sole correctness authority) and never decides correctness: callers only
 * invoke it when `score.correct === false`.
 *
 * The engine is fronted by the `TutorStrategy` interface so a live LLM tutor
 * (MCR-181) drops in behind the same async, string-typed contract — no JSX
 * crosses this boundary (KTD-7), so the move is serializable and loggable.
 */

/** The ladder rungs in climb order. Turn N (1-based) maps to rung N; turn ≥4 stays on `tell`. */
export const TUTOR_RUNGS: readonly TutorRung[] = ['pump', 'hint', 'prompt', 'tell']

/** Served at the pump rung when a checkpoint authors no `pump` of its own. */
export const DEFAULT_PUMP = 'What makes you say that?'

export type SerializableTutorQuestion =
  | {
      readonly kind: 'multiple-choice'
      readonly options: readonly { readonly id: string; readonly label: string }[]
      readonly answerId: string
    }
  | { readonly kind: 'point-of-sail'; readonly windRad: number }
  | {
      readonly kind: 'identify'
      readonly options: readonly { readonly id: string; readonly label: string }[]
      readonly answerId: string
    }

export interface SerializableTutorCheckpoint {
  readonly id: string
  readonly promptText: string
  readonly question: SerializableTutorQuestion
  readonly expectations?: Checkpoint['expectations']
  readonly misconceptions?: Checkpoint['misconceptions']
  readonly tutor?: Checkpoint['tutor']
}

export interface TutorContext {
  readonly checkpoint: SerializableTutorCheckpoint
  /** The wrong answer just submitted. */
  readonly answer: CheckpointAnswer
  /** From `scoreCheckpoint`. Precondition: `correct === false`. */
  readonly score: CheckpointScore
  /** 1-based count of wrong attempts so far, including this one. */
  readonly turn: number
}

export interface TutorRequestOptions {
  readonly signal?: AbortSignal
  readonly timeoutMs?: number
}

export interface TutorMove {
  readonly rung: TutorRung
  /** The coach's words — serializable text, never JSX. */
  readonly text: string
  /** Set when a misconception's trigger matched this wrong answer (hint/prompt only). */
  readonly matchedMisconceptionId?: string
  /** True once the ladder has bottomed at `tell`; the answer is revealed but never auto-entered. */
  readonly isFloor: boolean
}

export interface TutorStrategy {
  next(ctx: TutorContext, options?: TutorRequestOptions): Promise<TutorMove>
}

function textFromReactNode(node: ReactNode): string {
  if (node == null || typeof node === 'boolean') return ''
  if (typeof node === 'string' || typeof node === 'number' || typeof node === 'bigint') return String(node)
  if (Array.isArray(node)) return normalizeText(node.map(textFromReactNode).join(' '))
  if (isValidElement(node)) {
    const props = node.props as { children?: ReactNode }
    return textFromReactNode(props.children)
  }
  return ''
}

function normalizeText(text: string): string {
  return text.replace(/\s+/g, ' ').trim()
}

export function serializeTutorCheckpoint(checkpoint: Checkpoint): SerializableTutorCheckpoint {
  const question = checkpoint.question
  const serialQuestion: SerializableTutorQuestion =
    question.kind === 'point-of-sail'
      ? { kind: question.kind, windRad: question.windRad }
      : {
          kind: question.kind,
          options: question.options.map((option) => ({
            id: option.id,
            label: normalizeText(textFromReactNode(option.label)) || option.id,
          })),
          answerId: question.answerId,
        }

  return {
    id: checkpoint.id,
    promptText: normalizeText(textFromReactNode(checkpoint.prompt)),
    question: serialQuestion,
    expectations: checkpoint.expectations,
    misconceptions: checkpoint.misconceptions,
    tutor: checkpoint.tutor,
  }
}

export function createTutorContext({
  checkpoint,
  answer,
  score,
  turn,
}: {
  readonly checkpoint: Checkpoint
  readonly answer: CheckpointAnswer
  readonly score: CheckpointScore
  readonly turn: number
}): TutorContext {
  return { checkpoint: serializeTutorCheckpoint(checkpoint), answer, score, turn }
}

const tutorAbortError = () => new Error('Tutor request aborted')
const tutorTimeoutError = () => new Error('Tutor request timed out')

export function requestTutorMove(
  strategy: TutorStrategy,
  ctx: TutorContext,
  options: TutorRequestOptions = {},
): Promise<TutorMove> {
  const { signal, timeoutMs } = options
  if (signal?.aborted) return Promise.reject(tutorAbortError())

  return new Promise((resolve, reject) => {
    let timeoutId: ReturnType<typeof setTimeout> | undefined

    const cleanup = () => {
      if (timeoutId !== undefined) clearTimeout(timeoutId)
      signal?.removeEventListener('abort', onAbort)
    }
    const settle = <T>(fn: (value: T) => void, value: T) => {
      cleanup()
      fn(value)
    }
    const onAbort = () => settle(reject, tutorAbortError())

    signal?.addEventListener('abort', onAbort, { once: true })
    if (timeoutMs !== undefined && timeoutMs > 0) {
      timeoutId = setTimeout(() => settle(reject, tutorTimeoutError()), timeoutMs)
    }

    Promise.resolve()
      .then(() => strategy.next(ctx, options))
      .then((move) => settle(resolve, move), (error: unknown) => settle(reject, error))
  })
}

/**
 * First misconception whose triggers match this wrong answer (first-in-array precedence).
 * Exported so the closed-loop feed (MCR-176) can tag a checkpoint-miss review card with the
 * same misconception the tutor would surface — derived from the answer, independent of which
 * rung was shown.
 */
export function matchMisconception(
  checkpoint: { readonly misconceptions?: readonly Misconception[] },
  answer: CheckpointAnswer,
): Misconception | undefined {
  for (const m of checkpoint.misconceptions ?? []) {
    const triggers = m.triggers
    if (!triggers) continue
    if (answer.optionId !== undefined && triggers.optionIds?.some((id) => id === answer.optionId)) return m
    if (answer.band !== undefined && triggers.bands?.some((b) => b === answer.band)) return m
  }
  return undefined
}

/** The rung for a turn: clamp to [1,4], map to the ladder (turn 4+ → `tell`). */
export function rungForTurn(turn: number): TutorRung {
  const clamped = Math.min(Math.max(Math.floor(turn), 1), TUTOR_RUNGS.length)
  return TUTOR_RUNGS[clamped - 1]
}

/**
 * v1 scripted strategy: reads the authored ladder + misconceptions. Resolves
 * instantly (synchronous work wrapped in a Promise) so the async contract holds
 * without an LLM. The component awaits it exactly as it will await MCR-181.
 */
export const scriptedTutor: TutorStrategy = {
  next(ctx: TutorContext): Promise<TutorMove> {
    const rung = rungForTurn(ctx.turn)
    const isFloor = rung === 'tell'
    const ladder = ctx.checkpoint.tutor

    // pump is a content-free reflection; tell reveals the answer. Neither is
    // tailored to a misconception (PRD: "what makes you say that?" BEFORE correction).
    if (rung === 'pump') return Promise.resolve({ rung, text: ladder?.pump ?? DEFAULT_PUMP, isFloor })
    if (rung === 'tell') return Promise.resolve({ rung, text: ladder?.tell ?? '', isFloor })

    // hint / prompt: prefer the matched misconception's remediation; record the
    // match either way; fall back to the generic expectation-directed rung.
    const matched = matchMisconception(ctx.checkpoint, ctx.answer)
    const generic = rung === 'hint' ? (ladder?.hint ?? '') : (ladder?.prompt ?? '')
    return Promise.resolve({
      rung,
      text: matched?.remediation ?? generic,
      matchedMisconceptionId: matched?.id,
      isFloor,
    })
  },
}
